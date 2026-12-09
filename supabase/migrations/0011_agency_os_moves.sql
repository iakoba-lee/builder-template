-- Agency OS: stage gates, owners, due dates and the move functions.
-- See specs/003-agency-os-core.md ("Stages, owners and gates", "Allowed moves",
-- "Revision rounds").
--
-- move_deal() and move_deliverable() are the only way a stage changes. They
-- never raise for a failed gate: they return {"ok": false, "missing": [...]}
-- so the Move tab can show exactly what's left, and nothing is changed.

-- ---------------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------------

create or replace function has_check(p_deal_id uuid, p_deliverable_id uuid, p_key text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from deal_checks
    where deal_id = p_deal_id
      and deliverable_id is not distinct from p_deliverable_id
      and key = p_key
  );
$$;

create or replace function blank(p_value text)
returns boolean
language sql immutable
as $$
  select p_value is null or length(trim(p_value)) = 0;
$$;

-- Which role owns each stage. Script and review owners vary by client.
create or replace function deal_stage_owner_role(p_stage text)
returns text
language sql immutable
as $$
  select case p_stage
    when 'new_contact' then 'partnerships_coordinator'
    when 'negotiating' then 'partnerships_coordinator'
    when 'deal_made' then 'brand_manager'
    when 'awaiting_shipment' then 'partnerships_coordinator'
    when 'in_production' then 'brand_manager'
    when 'ar' then 'brand_manager'
    when 'paid' then 'brand_manager'
    else null
  end;
$$;

create or replace function deliverable_stage_owner_role(p_stage text, p_client_id uuid)
returns text
language sql stable security definer set search_path = public
as $$
  select case p_stage
    when 'scripted' then coalesce(s.script_owner_role, 'brand_manager')
    when 'ready_to_film' then 'creator'
    when 'sent_to_editing' then 'editing_manager'
    when 'editor_assigned' then 'editor'
    when 'draft_completed' then 'editing_manager'
    when 'bm_review' then coalesce(s.review_owner_role, 'brand_manager')
    when 'sent_to_brand' then coalesce(s.review_owner_role, 'brand_manager')
    when 'revision_refilm' then 'creator'
    when 'revision_edit' then 'editor'
    when 'accepted' then 'brand_manager'
    when 'posted' then 'posting_assistant'
    else null
  end
  from (select 1) one
  left join client_deal_settings s on s.client_id = p_client_id;
$$;

-- The person who holds a role for a client. Editors come from the
-- deliverable; creators don't sign in yet, so their stages have no member
-- owner (owner_role = 'creator' shows on the card). If nobody holds the role
-- for this client, an admin owns it, so no open deal is ever unowned.
create or replace function resolve_owner(p_client_id uuid, p_role text, p_editor_id uuid)
returns uuid
language sql stable security definer set search_path = public
as $$
  select case
    when p_role is null or p_role = 'creator' then null
    when p_role = 'editor' then p_editor_id
    else coalesce(
      (select tm.id from team_members tm
         join team_member_clients tmc on tmc.team_member_id = tm.id
        where tmc.client_id = p_client_id and tm.role = p_role and tm.active
        order by tm.created_at limit 1),
      (select tm.id from team_members tm
         left join team_member_clients tmc
           on tmc.team_member_id = tm.id and tmc.client_id = p_client_id
        where tm.role = 'admin' and tm.active
        order by (tmc.client_id is null), tm.created_at limit 1)
    )
  end;
$$;

-- Suggested due dates (spec 003, approved 2026-12-09). The mover can change
-- them on every move.
create or replace function default_deal_due(p_stage text, p_deal deals)
returns date
language plpgsql stable security definer set search_path = public
as $$
declare
  today date := agency_today();
begin
  return case p_stage
    when 'new_contact' then today + 1
    when 'negotiating' then today + 3
    when 'deal_made' then today + 1
    when 'awaiting_shipment' then today + 7
    when 'in_production' then coalesce(p_deal.post_deadline, today + 14)
    when 'ar' then coalesce(
      (select max(due_on) + 5 from invoices where deal_id = p_deal.id),
      today + 7)
    else null
  end;
end;
$$;

create or replace function default_deliverable_due(p_stage text, p_item deliverables, p_deal deals)
returns date
language plpgsql stable
as $$
declare
  today date := agency_today();
begin
  return case p_stage
    -- greatest() skips nulls, so a missing post deadline is handled explicitly.
    when 'scripted' then case when p_deal.post_deadline is null then today + 3
                              else greatest(today, p_deal.post_deadline - 10) end
    when 'ready_to_film' then coalesce(
      p_item.planned_film_on,
      case when p_deal.post_deadline is null then today + 3
           else greatest(today, p_deal.post_deadline - 7) end)
    when 'sent_to_editing' then today + 1
    when 'editor_assigned' then coalesce(p_item.draft_due_on, today + 3)
    when 'draft_completed' then today + 1
    when 'bm_review' then today + 1
    when 'sent_to_brand' then today + 2
    when 'revision_refilm' then today + 3
    when 'revision_edit' then today + 2
    when 'accepted' then coalesce(p_item.post_on, today + 2)
    when 'posted' then today + 1
    else null
  end;
end;
$$;

-- Recommended film date shown at Ready to be Filmed.
create or replace function recommended_film_date(p_deal_id uuid)
returns date
language sql stable
as $$
  select case when post_deadline is null then null
              else greatest(agency_today(), post_deadline - 7) end
  from deals where id = p_deal_id;
$$;

-- ---------------------------------------------------------------------------
-- Gates: what's still missing before the current stage can be left
-- ---------------------------------------------------------------------------

create or replace function deal_missing(p_deal_id uuid)
returns text[]
language plpgsql stable
as $$
declare
  d deals;
  c contacts;
  invoiced numeric;
  paid numeric;
begin
  select * into d from deals where id = p_deal_id;
  if not found then
    return array['Deal not found'];
  end if;
  select * into c from contacts where id = d.contact_id;

  if d.stage = 'new_contact' then
    return array_remove(array[
      case when d.brand_org_id is null then 'Brand' end,
      case when d.direction is null then 'Inbound or outbound' end,
      case when c.id is null then 'Contact name' end,
      case when blank(c.email) then 'Contact email' end,
      case when blank(d.channel) then 'Channel' end,
      case when blank(d.gmail_thread_url) then 'Gmail thread link' end,
      case when blank(d.deliverable_requested) then 'Deliverable requested' end,
      case when not has_check(d.id, null, 'first_reply_sent') then 'First reply sent' end,
      case when not has_check(d.id, null, 'lead_fit') then 'Lead is a fit' end
    ], null);

  elsif d.stage = 'negotiating' then
    return array_remove(array[
      case when blank(d.deliverables_agreed) then 'Deliverables agreed' end,
      case when blank(d.video_length) then 'Video length' end,
      case when d.rate is null then 'Rate' end,
      case when blank(d.usage_rights) and not d.usage_rights_none then 'Usage rights (or none)' end,
      case when d.post_deadline is null then 'Post deadline' end,
      case when d.revision_limit is null then 'Revision limit' end,
      case when d.extra_revision_fee is null then 'Extra revision fee' end,
      case when blank(d.payment_terms) then 'Payment terms' end,
      case when not has_check(d.id, null, 'rate_approved') then 'Rate approved by Brand Manager' end
    ], null);

  elsif d.stage = 'deal_made' then
    return array_remove(array[
      case when blank(d.contract_url) and not d.no_contract then 'Signed contract (or no contract)' end,
      case when not exists (
        select 1 from invoices i
        where i.deal_id = d.id and i.kind = 'deal'
          and not blank(i.number) and not blank(i.url) and i.due_on is not null
      ) then 'Invoice with number, link, amount and due date' end,
      case when d.deal_value is null then 'Deal value' end,
      case when d.commission_source is null then 'Organic or agency-sourced' end,
      case when d.commission_pct is null then 'Commission %' end,
      case when d.close_date is null then 'Close date' end,
      case when d.physical_product is null then 'Physical product (yes or no)' end,
      case when not exists (select 1 from deliverables where deal_id = d.id)
        then 'At least one deliverable' end
    ], null);

  elsif d.stage = 'awaiting_shipment' then
    return array_remove(array[
      case when blank(d.tracking_number) then 'Tracking number' end,
      case when not has_check(d.id, null, 'creator_notified') then 'Creator told about shipment' end,
      case when d.product_arrived_on is null then 'Product arrival date' end
    ], null);

  elsif d.stage = 'in_production' then
    return array_remove(array[
      case when not exists (select 1 from deliverables where deal_id = d.id)
        or exists (select 1 from deliverables
                   where deal_id = d.id and stage is distinct from 'complete')
        then 'Every deliverable posted' end
    ], null);

  elsif d.stage = 'ar' then
    select coalesce(sum(amount), 0) into invoiced from invoices where deal_id = d.id;
    select coalesce(sum(amount), 0) into paid from payments where deal_id = d.id;
    return array_remove(array[
      case when invoiced = 0 or paid < invoiced then 'Payment received in full' end,
      case when d.commission_amount is null then 'Agency commission recorded' end,
      case when not d.payout_pending then 'Flagged for creator payout' end
    ], null);
  end if;

  return '{}';
end;
$$;

create or replace function deliverable_missing(p_deliverable_id uuid)
returns text[]
language plpgsql stable
as $$
declare
  v deliverables;
  d deals;
  r revision_rounds;
begin
  select * into v from deliverables where id = p_deliverable_id;
  if not found then
    return array['Deliverable not found'];
  end if;
  select * into d from deals where id = v.deal_id;
  select * into r from revision_rounds
   where deliverable_id = v.id order by round_number desc limit 1;

  if v.stage is null then
    return array['Deal is not in production yet'];

  elsif v.stage = 'scripted' then
    return array_remove(array[
      case when blank(v.script_url) then 'Script link' end,
      case when not has_check(d.id, v.id, 'script_requirements_covered') then 'Every brief requirement covered' end,
      case when not has_check(d.id, v.id, 'script_internal_approved') then 'Script approved internally' end,
      case when d.script_brand_approval_required
            and not has_check(d.id, v.id, 'script_brand_approved') then 'Script approved by brand' end
    ], null);

  elsif v.stage = 'ready_to_film' then
    return array_remove(array[
      case when v.planned_film_on is null then 'Planned film date' end,
      case when blank(v.footage_url) then 'Footage drive link' end,
      case when v.filmed_on is null then 'Actual film date' end
    ], null);

  elsif v.stage = 'sent_to_editing' then
    return array_remove(array[
      case when not has_check(d.id, v.id, 'footage_usable') then 'Footage complete and usable' end,
      case when v.editor_member_id is null then 'Editor assigned' end,
      case when v.draft_due_on is null then 'Draft due date' end
    ], null);

  elsif v.stage = 'editor_assigned' then
    return array_remove(array[
      case when blank(v.draft_url) then 'Draft link' end
    ], null);

  elsif v.stage = 'draft_completed' then
    return array_remove(array[
      case when not has_check(d.id, v.id, 'qc_length') then 'QC: correct length' end,
      case when not has_check(d.id, v.id, 'qc_requirements') then 'QC: brand requirements met' end,
      case when not has_check(d.id, v.id, 'qc_disclosure') then 'QC: sponsor disclosure present' end,
      case when not has_check(d.id, v.id, 'qc_links') then 'QC: links and calls to action right' end
    ], null);

  elsif v.stage = 'bm_review' then
    return array_remove(array[
      case when not has_check(d.id, v.id, 'draft_sent_to_brand') then 'Draft sent to brand' end
    ], null);

  elsif v.stage = 'revision_refilm' then
    return array_remove(array[
      case when blank(r.new_footage_url) then 'New footage link' end
    ], null);

  elsif v.stage = 'revision_edit' then
    return array_remove(array[
      case when blank(r.revised_draft_url) then 'Revised draft link' end,
      case when exists (select 1 from revision_items
                        where round_id = r.id and addressed_at is null)
        then 'Every brand note addressed' end,
      case when r.review_checked_at is null then 'Revised draft checked' end
    ], null);

  elsif v.stage = 'accepted' then
    return array_remove(array[
      case when blank(v.approval_email_url) then 'Approval email link' end,
      case when v.post_on is null then 'Agreed post date' end,
      case when blank(v.final_file_url) then 'Final file' end,
      case when blank(v.caption) then 'Caption' end,
      case when blank(v.title) then 'Title' end,
      case when cardinality(v.required_platforms) = 0 then 'Required platforms' end
    ], null);

  elsif v.stage = 'posted' then
    return array_remove(array[
      case when cardinality(v.required_platforms) = 0 or exists (
        select 1 from unnest(v.required_platforms) p(platform)
        where not exists (
          select 1 from deliverable_posts dp
          where dp.deliverable_id = v.id and dp.platform = p.platform
            and not blank(dp.live_url)))
        then 'Live link on every required platform' end,
      case when d.ad_codes_required and exists (
        select 1 from deliverable_posts dp
        where dp.deliverable_id = v.id and blank(dp.ad_code))
        then 'Ad code on every post' end,
      case when not has_check(d.id, v.id, 'links_emailed_to_brand') then 'Links and codes emailed to brand' end
    ], null);
  end if;

  -- sent_to_brand has no fields: the brand's answer picks the next stage.
  return '{}';
end;
$$;

-- ---------------------------------------------------------------------------
-- Starting production: every not-yet-started deliverable goes to Scripted
-- ---------------------------------------------------------------------------

create or replace function start_deliverables(p_deal_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  d deals;
  v deliverables;
  v_role text;
begin
  select * into d from deals where id = p_deal_id;
  for v in select * from deliverables where deal_id = p_deal_id and stage is null loop
    v_role := deliverable_stage_owner_role('scripted', d.client_id);
    update deliverables set
      stage = 'scripted',
      owner_role = v_role,
      owner_member_id = resolve_owner(d.client_id, v_role, v.editor_member_id),
      next_due_on = default_deliverable_due('scripted', v, d)
    where id = v.id;
    insert into stage_history (deal_id, deliverable_id, client_id, from_stage, to_stage,
                               moved_by, moved_by_email, source, note)
    values (d.id, v.id, d.client_id, null, 'scripted', current_member_id(),
            auth.jwt() ->> 'email', 'system', 'Production started');
  end loop;
end;
$$;

-- A deliverable added while its deal is already in production starts too.
create or replace function start_new_deliverable()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.stage is null
     and exists (select 1 from deals where id = new.deal_id and stage = 'in_production') then
    perform start_deliverables(new.deal_id);
  end if;
  return null;
end;
$$;

create trigger deliverables_start after insert on deliverables
  for each row execute function start_new_deliverable();

-- ---------------------------------------------------------------------------
-- move_deal
-- ---------------------------------------------------------------------------

create or replace function move_deal(
  p_deal_id uuid,
  p_to_stage text,
  p_note text default null,
  p_next_due_on date default null,
  p_owner_member_id uuid default null,
  p_lost_reason text default null,
  p_override boolean default false
)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  d deals;
  v_missing text[] := '{}';
  v_role text;
  v_allowed boolean;
begin
  select * into d from deals where id = p_deal_id for update;
  if not found or not can_access_client(d.client_id) then
    raise exception 'Deal not found or not allowed';
  end if;
  if deal_is_archived(d.id) then
    raise exception 'Archived deals are read-only';
  end if;
  if p_override and (not is_agency_admin() or blank(p_note)) then
    raise exception 'An override needs an admin and a note';
  end if;
  if p_to_stage = d.stage then
    raise exception 'Deal is already in %', p_to_stage;
  end if;

  v_allowed := case
    when p_to_stage = 'lost' then d.stage in (
      'new_contact', 'negotiating', 'deal_made', 'awaiting_shipment', 'in_production')
    else (d.stage, p_to_stage) in (
      ('new_contact', 'negotiating'),
      ('negotiating', 'deal_made'),
      ('deal_made', 'awaiting_shipment'),
      ('deal_made', 'in_production'),
      ('awaiting_shipment', 'in_production'),
      ('in_production', 'ar'),
      ('ar', 'paid'))
  end;

  if not p_override then
    if not v_allowed then
      raise exception 'Can''t move a deal from % to %', d.stage, p_to_stage;
    end if;

    if p_to_stage = 'lost' then
      v_missing := array_remove(array[
        case when p_lost_reason is null or p_lost_reason not in (
          'brand_silent', 'rate_too_low', 'not_a_fit', 'brand_cancelled',
          'creator_declined', 'other') then 'Reason lost' end,
        case when blank(p_note) then 'Note on why it was lost' end
      ], null);
    else
      v_missing := deal_missing(d.id);
      if d.stage = 'deal_made' and p_to_stage = 'awaiting_shipment'
         and d.physical_product is false then
        v_missing := v_missing || 'No physical product: go straight to production'::text;
      elsif d.stage = 'deal_made' and p_to_stage = 'in_production'
         and d.physical_product is true then
        v_missing := v_missing || 'Physical product: goes to Awaiting Shipment first'::text;
      end if;
    end if;

    if cardinality(v_missing) > 0 then
      return jsonb_build_object('ok', false, 'missing', to_jsonb(v_missing));
    end if;
  end if;

  v_role := deal_stage_owner_role(p_to_stage);
  update deals set
    stage = p_to_stage,
    owner_role = v_role,
    owner_member_id = coalesce(p_owner_member_id, resolve_owner(d.client_id, v_role, null)),
    next_due_on = coalesce(p_next_due_on, default_deal_due(p_to_stage, d)),
    closed_at = case when p_to_stage in ('paid', 'lost') then now() else null end,
    lost_reason = case when p_to_stage = 'lost' then p_lost_reason else lost_reason end,
    lost_note = case when p_to_stage = 'lost' then p_note else lost_note end
  where id = d.id;

  insert into stage_history (deal_id, client_id, from_stage, to_stage, moved_by,
                             moved_by_email, source, note)
  values (d.id, d.client_id, d.stage, p_to_stage, current_member_id(),
          auth.jwt() ->> 'email', case when p_override then 'override' else 'user' end,
          p_note);

  if p_to_stage = 'in_production' then
    perform start_deliverables(d.id);
  end if;

  return jsonb_build_object('ok', true, 'missing', '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- move_deliverable
-- ---------------------------------------------------------------------------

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
    raise exception 'Deliverable not found or not allowed';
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
-- Who can call what
-- ---------------------------------------------------------------------------

revoke execute on function
  move_deal(uuid, text, text, date, uuid, text, boolean),
  move_deliverable(uuid, text, text, date, uuid, text[], boolean),
  start_deliverables(uuid),
  deal_missing(uuid),
  deliverable_missing(uuid),
  recommended_film_date(uuid)
  from public, anon;

-- Called by the gate checks, which run as the signed-in user.
grant execute on function
  has_check(uuid, uuid, text),
  blank(text)
  to authenticated;

grant execute on function
  move_deal(uuid, text, text, date, uuid, text, boolean),
  move_deliverable(uuid, text, text, date, uuid, text[], boolean),
  deal_missing(uuid),
  deliverable_missing(uuid),
  recommended_film_date(uuid)
  to authenticated;
