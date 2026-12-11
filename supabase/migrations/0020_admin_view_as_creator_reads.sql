-- Admin view-as (look-around only): let an agency admin call the creator
-- read RPCs scoped to another creator's assignments. The optional
-- p_as_member_id is ignored unless is_agency_admin(). Zero-arg callers
-- (real creators) keep the previous behaviour via the default null.

drop function if exists creator_client_ids();
drop function if exists creator_deals();
drop function if exists creator_deliverables();
drop function if exists creator_deal_metrics();

create or replace function creator_client_ids(p_as_member_id uuid default null)
returns setof uuid
language sql stable security definer set search_path = public
as $$
  select tmc.client_id
  from team_member_clients tmc
  join team_members tm on tm.id = tmc.team_member_id and tm.active and tm.role = 'creator'
  where tmc.team_member_id = case
    when p_as_member_id is null then current_member_id()
    when is_agency_admin() then p_as_member_id
    else null
  end;
$$;

create or replace function creator_deals(p_as_member_id uuid default null)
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
  where d.client_id in (select creator_client_ids(p_as_member_id))
    and d.stage in ('deal_made', 'awaiting_shipment', 'in_production', 'ar', 'paid');
$$;

create or replace function creator_deliverables(p_as_member_id uuid default null)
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
  where d.client_id in (select creator_client_ids(p_as_member_id))
    and d.stage in ('deal_made', 'awaiting_shipment', 'in_production', 'ar', 'paid');
$$;

create or replace function creator_deal_metrics(p_as_member_id uuid default null)
returns table (
  client_id uuid,
  stage text,
  lead_type text,
  source text,
  inquired_on date,
  closed_on date,
  deal_value numeric,
  received numeric
)
language sql stable security definer set search_path = public
as $$
  select
    d.client_id,
    d.stage,
    d.lead_type,
    nullif(trim(d.channel), ''),
    (d.created_at at time zone 'America/Denver')::date,
    case when d.stage in ('deal_made', 'awaiting_shipment', 'in_production', 'ar', 'paid')
      then coalesce(
        d.close_date,
        (select min(h.moved_at at time zone 'America/Denver')::date
           from stage_history h where h.deal_id = d.id and h.to_stage = 'deal_made'),
        (d.created_at at time zone 'America/Denver')::date)
    end,
    d.deal_value,
    (select coalesce(sum(p.amount), 0) from payments p where p.deal_id = d.id)
  from deals d
  where d.client_id in (select creator_client_ids(p_as_member_id));
$$;

revoke execute on function creator_client_ids(uuid) from public, anon;
grant execute on function creator_client_ids(uuid) to authenticated, service_role;

revoke execute on function creator_deals(uuid) from public, anon;
grant execute on function creator_deals(uuid) to authenticated, service_role;

revoke execute on function creator_deliverables(uuid) from public, anon;
grant execute on function creator_deliverables(uuid) to authenticated, service_role;

revoke execute on function creator_deal_metrics(uuid) from public, anon;
grant execute on function creator_deal_metrics(uuid) to authenticated, service_role;
