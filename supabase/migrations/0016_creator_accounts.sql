-- Creator accounts (spec 003, "Creator accounts", added 2026-12-09).
--
-- A creator is a team_members row with role 'creator', assigned to their own
-- client. Creators get NO direct access to the deal tables: the access
-- helpers below treat them as outside every client, so RLS hides deals,
-- contacts, invoices, history and the change log from them. Instead, their
-- pages read through creator_deals() / creator_deliverables(), which return
-- only what a creator should see (confirmed deals from Deal Made on, their
-- videos, dates and money with their cut first). They can do their own steps
-- through the creator_* functions and two moves in move_deliverable().
--
-- "Staff" = everyone on the team except creators. Admins on the link-page
-- allowlist without a team row count as staff.

create or replace function is_staff()
returns boolean
language sql stable security definer set search_path = public
as $$
  select is_agency_admin()
      or (current_member_id() is not null and current_member_role() <> 'creator');
$$;

-- Clients a signed-in creator belongs to (empty for everyone else).
create or replace function creator_client_ids()
returns setof uuid
language sql stable security definer set search_path = public
as $$
  select tmc.client_id
  from team_member_clients tmc
  where tmc.team_member_id = current_member_id()
    and current_member_role() = 'creator';
$$;

-- Staff only: creators are outside every client for direct table access.
create or replace function can_access_client(p_client_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select is_agency_admin() or (
    current_member_role() is distinct from 'creator'
    and exists (
      select 1 from team_member_clients tmc
      where tmc.client_id = p_client_id
        and tmc.team_member_id = current_member_id()
    )
  );
$$;

-- Team list, client assignments, brands and contacts: staff only. A creator
-- can read their own team row and assignment, nothing else (no emails of the
-- team or of brand contacts).
drop policy "Team reads team members" on team_members;
create policy "Staff read team members; everyone reads their own row" on team_members
  for select using (is_staff() or email = lower(auth.jwt() ->> 'email'));

drop policy "Team reads client assignments" on team_member_clients;
create policy "Staff read assignments; everyone reads their own" on team_member_clients
  for select using (is_staff() or team_member_id = current_member_id());

drop policy "Team reads organizations" on organizations;
drop policy "Team adds organizations" on organizations;
drop policy "Team edits organizations" on organizations;
create policy "Staff read organizations" on organizations for select using (is_staff());
create policy "Staff add organizations" on organizations for insert with check (is_staff());
create policy "Staff edit organizations" on organizations
  for update using (is_staff()) with check (is_staff());

drop policy "Team reads contacts" on contacts;
drop policy "Team adds contacts" on contacts;
drop policy "Team edits contacts" on contacts;
create policy "Staff read contacts" on contacts for select using (is_staff());
create policy "Staff add contacts" on contacts for insert with check (is_staff());
create policy "Staff edit contacts" on contacts
  for update using (is_staff()) with check (is_staff());

-- ---------------------------------------------------------------------------
-- What a creator sees
-- ---------------------------------------------------------------------------

create or replace function creator_deals()
returns table (
  id uuid,
  client_id uuid,
  title text,
  brand_name text,
  stage text,
  deliverable_requested text[],
  post_deadline date,
  physical_product boolean,
  product_arrived_on date,
  close_date date,
  deal_value numeric,
  agency_fee numeric,
  creator_cut numeric,
  received numeric,
  closed_at timestamptz
)
language sql stable security definer set search_path = public
as $$
  select
    d.id, d.client_id, d.title, o.name, d.stage, d.deliverable_requested,
    d.post_deadline, d.physical_product, d.product_arrived_on, d.close_date,
    d.deal_value,
    fee.amount,
    d.deal_value - fee.amount,
    (select coalesce(sum(p.amount), 0) from payments p where p.deal_id = d.id),
    d.closed_at
  from deals d
  left join organizations o on o.id = d.brand_org_id
  cross join lateral (
    select coalesce(d.commission_amount,
                    round(d.deal_value * d.commission_pct / 100, 2)) as amount
  ) fee
  where d.client_id in (select creator_client_ids())
    and d.stage in ('deal_made', 'awaiting_shipment', 'in_production', 'ar', 'paid');
$$;

create or replace function creator_deliverables()
returns table (
  id uuid,
  deal_id uuid,
  type text,
  label text,
  stage text,
  owner_role text,
  next_due_on date,
  script_url text,
  planned_film_on date,
  filmed_on date,
  footage_url text,
  post_on date,
  posted_on date,
  rounds integer,
  current_round_id uuid,
  current_round_notes text[],
  new_footage_url text,
  missing text[]
)
language sql stable security definer set search_path = public
as $$
  select
    v.id, v.deal_id, v.type, v.label, v.stage, v.owner_role, v.next_due_on,
    v.script_url, v.planned_film_on, v.filmed_on, v.footage_url, v.post_on,
    v.posted_on,
    (select count(*)::int from revision_rounds r where r.deliverable_id = v.id),
    cr.id,
    (select array_agg(i.text order by i.position) from revision_items i where i.round_id = cr.id),
    cr.new_footage_url,
    case when v.owner_role = 'creator' then deliverable_missing(v.id) else '{}'::text[] end
  from deliverables v
  join deals d on d.id = v.deal_id
  left join lateral (
    select r.id, r.new_footage_url from revision_rounds r
    where r.deliverable_id = v.id order by r.round_number desc limit 1
  ) cr on true
  where d.client_id in (select creator_client_ids())
    and d.stage in ('deal_made', 'awaiting_shipment', 'in_production', 'ar', 'paid');
$$;

-- ---------------------------------------------------------------------------
-- What a creator can do (their own steps only)
-- ---------------------------------------------------------------------------

-- Awaiting Shipment: the creator confirms the product arrived.
create or replace function creator_confirm_arrival(p_deal_id uuid, p_arrived_on date)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if p_arrived_on is null then
    raise exception 'Arrival date is required';
  end if;
  update deals set product_arrived_on = p_arrived_on
  where id = p_deal_id
    and stage = 'awaiting_shipment'
    and client_id in (select creator_client_ids());
  if not found then
    raise exception 'Deal not found or not waiting on a shipment';
  end if;
end;
$$;

-- Ready to be Filmed: planned date, footage link, actual film date.
create or replace function creator_update_filming(
  p_deliverable_id uuid,
  p_planned_film_on date,
  p_footage_url text,
  p_filmed_on date
)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  update deliverables v set
    planned_film_on = p_planned_film_on,
    footage_url = nullif(trim(p_footage_url), ''),
    filmed_on = p_filmed_on
  where v.id = p_deliverable_id
    and v.stage = 'ready_to_film'
    and v.client_id in (select creator_client_ids());
  if not found then
    raise exception 'Video not found or not ready to film';
  end if;
end;
$$;

-- In Revision: Re-film: the new footage link on the open round.
create or replace function creator_set_refilm_footage(p_deliverable_id uuid, p_footage_url text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_round uuid;
begin
  select r.id into v_round
  from revision_rounds r
  join deliverables v on v.id = r.deliverable_id
  where v.id = p_deliverable_id
    and v.stage = 'revision_refilm'
    and v.client_id in (select creator_client_ids())
  order by r.round_number desc
  limit 1;
  if v_round is null then
    raise exception 'Video not found or not waiting on a re-film';
  end if;
  update revision_rounds set new_footage_url = nullif(trim(p_footage_url), '')
  where id = v_round;
end;
$$;

-- move_deliverable(), unchanged except creators may make their two moves.
create or replace function move_deliverable(
  p_deliverable_id uuid,
  p_to_stage text,
  p_note text default null,
  p_next_due_on date default null,
  p_owner_member_id uuid default null,
  p_items text[] default null,      -- the brand's notes, when starting a round
  p_override boolean default false
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v deliverables;
  d deals;
  r revision_rounds;
  v_missing text[] := '{}';
  v_items text[];
  v_role text;
  v_round integer;
  v_limit integer;
  v_editor uuid;
begin
  select * into v from deliverables where id = p_deliverable_id for update;
  if not found then
    raise exception 'Deliverable not found or not allowed';
  end if;
  select * into d from deals where id = v.deal_id for update;
  if not can_access_client(d.client_id) then
    -- Creators may do exactly their own two hand-offs, gates and all:
    -- filmed (Ready to be Filmed → Sent to Editing) and re-filmed
    -- (Re-film → Edit). Nothing else, and never an override.
    if not (
      current_member_role() = 'creator'
      and d.client_id in (select creator_client_ids())
      and not p_override
      and (v.stage, p_to_stage) in (('ready_to_film', 'sent_to_editing'),
                                    ('revision_refilm', 'revision_edit'))
    ) then
      raise exception 'Deliverable not found or not allowed';
    end if;
  end if;
  if deal_is_archived(d.id) then
    raise exception 'Archived deals are read-only';
  end if;
  if p_override and (not is_agency_admin() or blank(p_note)) then
    raise exception 'An override needs an admin and a note';
  end if;
  if p_to_stage is not distinct from v.stage then
    raise exception 'Deliverable is already in %', p_to_stage;
  end if;

  select * into r from revision_rounds
   where deliverable_id = v.id order by round_number desc limit 1;

  v_items := array(
    select trim(x) from unnest(coalesce(p_items, '{}')) x where not blank(x));

  if not p_override then
    if d.stage <> 'in_production' then
      raise exception 'The deal isn''t in production';
    end if;
    if v.stage is null or (v.stage, p_to_stage) not in (
      ('scripted', 'ready_to_film'),
      ('ready_to_film', 'sent_to_editing'),
      ('sent_to_editing', 'editor_assigned'),
      ('editor_assigned', 'draft_completed'),
      ('draft_completed', 'bm_review'),
      ('bm_review', 'sent_to_brand'),
      ('bm_review', 'editor_assigned'),
      ('sent_to_brand', 'accepted'),
      ('sent_to_brand', 'revision_refilm'),
      ('sent_to_brand', 'revision_edit'),
      ('revision_refilm', 'revision_edit'),
      ('revision_edit', 'sent_to_brand'),
      ('accepted', 'posted'),
      ('posted', 'complete')) then
      raise exception 'Can''t move a deliverable from % to %', v.stage, p_to_stage;
    end if;

    if v.stage = 'bm_review' and p_to_stage = 'editor_assigned' then
      -- Internal fix: notes required, not a brand round.
      if blank(p_note) then
        v_missing := array['Fix notes for the editor'];
      end if;
    elsif v.stage = 'sent_to_brand' and p_to_stage in ('revision_refilm', 'revision_edit') then
      if cardinality(v_items) = 0 then
        v_missing := array['The brand''s requested changes'];
      end if;
    elsif v.stage = 'sent_to_brand' and p_to_stage = 'accepted' then
      v_missing := '{}';
    else
      v_missing := deliverable_missing(v.id);
    end if;

    if cardinality(v_missing) > 0 then
      return jsonb_build_object('ok', false, 'missing', to_jsonb(v_missing));
    end if;
  end if;

  -- Stamps for the stage being left -----------------------------------------
  if v.stage = 'scripted' then
    update deliverables set scripted_on = coalesce(scripted_on, agency_today()) where id = v.id;
  end if;

  if v.stage = 'sent_to_brand' and r.id is not null
     and r.sent_back_at is not null and r.brand_replied_at is null then
    update revision_rounds set brand_replied_at = now() where id = r.id;
  end if;

  if v.stage = 'revision_refilm' and p_to_stage = 'revision_edit' and r.id is not null then
    update revision_rounds set refilm_done_at = now() where id = r.id;
  end if;

  if v.stage = 'revision_edit' and p_to_stage = 'sent_to_brand' and r.id is not null then
    update revision_rounds set sent_back_at = now() where id = r.id;
  end if;

  if v.stage = 'bm_review' and p_to_stage = 'editor_assigned' then
    -- The draft goes back through QC after an internal fix.
    delete from deal_checks
     where deliverable_id = v.id
       and key in ('qc_length', 'qc_requirements', 'qc_disclosure', 'qc_links',
                   'draft_sent_to_brand');
  end if;

  -- A new brand revision round ----------------------------------------------
  if v.stage = 'sent_to_brand' and p_to_stage in ('revision_refilm', 'revision_edit') then
    v_round := coalesce(r.round_number, 0) + 1;
    select coalesce(d.revision_limit, s.included_revision_rounds, 3) into v_limit
      from (select 1) one
      left join client_deal_settings s on s.client_id = d.client_id;

    insert into revision_rounds (deliverable_id, deal_id, client_id, round_number, type,
                                 billable, created_by)
    values (v.id, d.id, d.client_id, v_round,
            case when p_to_stage = 'revision_refilm' then 'refilm_edit' else 'edit_only' end,
            v_round > v_limit, current_member_id())
    returning * into r;

    insert into revision_items (round_id, deal_id, client_id, text, position)
    select r.id, d.id, d.client_id, item, ord - 1
      from unnest(v_items) with ordinality as t(item, ord);
  end if;

  -- Move --------------------------------------------------------------------
  v_role := deliverable_stage_owner_role(p_to_stage, d.client_id);
  v_editor := v.editor_member_id;

  update deliverables set
    stage = p_to_stage,
    owner_role = v_role,
    owner_member_id = coalesce(p_owner_member_id, resolve_owner(d.client_id, v_role, v_editor)),
    next_due_on = coalesce(p_next_due_on, default_deliverable_due(p_to_stage, v, d)),
    ready_on = case when p_to_stage = 'ready_to_film' then agency_today() else ready_on end,
    posted_on = case when p_to_stage = 'complete' then coalesce(posted_on, agency_today())
                     else posted_on end
  where id = v.id;

  insert into stage_history (deal_id, deliverable_id, client_id, from_stage, to_stage,
                             moved_by, moved_by_email, source, note)
  values (d.id, v.id, d.client_id, v.stage, p_to_stage, current_member_id(),
          auth.jwt() ->> 'email', case when p_override then 'override' else 'user' end,
          p_note);

  -- Last deliverable posted: the deal moves to AR -----------------------------
  if p_to_stage = 'complete' and d.stage = 'in_production'
     and not exists (select 1 from deliverables
                     where deal_id = d.id and stage is distinct from 'complete') then
    v_role := deal_stage_owner_role('ar');
    update deals set
      stage = 'ar',
      owner_role = v_role,
      owner_member_id = resolve_owner(d.client_id, v_role, null),
      next_due_on = default_deal_due('ar', d)
    where id = d.id;

    insert into stage_history (deal_id, client_id, from_stage, to_stage, moved_by,
                               moved_by_email, source, note)
    values (d.id, d.client_id, 'in_production', 'ar', current_member_id(),
            auth.jwt() ->> 'email', 'system', 'Every deliverable posted');
  end if;

  return jsonb_build_object('ok', true, 'missing', '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants (0013's rules: nothing for anon; helpers not callable directly)
-- ---------------------------------------------------------------------------

revoke execute on function
  is_staff(),
  creator_client_ids(),
  can_access_client(uuid),
  creator_deals(),
  creator_deliverables(),
  creator_confirm_arrival(uuid, date),
  creator_update_filming(uuid, date, text, date),
  creator_set_refilm_footage(uuid, text),
  move_deliverable(uuid, text, text, date, uuid, text[], boolean)
  from public, anon;

grant execute on function
  is_staff(),
  creator_client_ids(),
  can_access_client(uuid),
  creator_deals(),
  creator_deliverables(),
  creator_confirm_arrival(uuid, date),
  creator_update_filming(uuid, date, text, date),
  creator_set_refilm_footage(uuid, text),
  move_deliverable(uuid, text, text, date, uuid, text[], boolean)
  to authenticated;
