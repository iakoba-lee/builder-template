-- Referral vs organic, and the numbers behind the creator dashboard.
--
-- deals.lead_type: did the inquiry come by referral or find the creator on its
-- own? Required to leave New Contact. It also sets the commission (Jacob,
-- 2026-12-09): organic = the client's organic rate (20%), referral = the
-- client's agency rate (30%). A trigger fills commission_pct when lead_type is
-- set or changes, and keeps the older commission_source column in step; the
-- % can still be edited by hand for an unusual deal. Deal Made no longer asks
-- for "organic or agency-sourced" separately.
--
-- creator_deal_metrics(): one row per deal for the signed-in creator's
-- clients, ALL stages (leads and Lost included), so their dashboard can count
-- inquiries. It returns numbers and dates only: no title, brand or contact.
-- Their deal tracker still shows deals from Deal Made on (creator_deals()).

alter table deals
  add column lead_type text check (lead_type in ('organic', 'referral'));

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
      case when blank(d.channel) then 'Source' end,
      case when d.lead_type is null then 'Referral or organic' end,
      case when blank(d.gmail_thread_url) then 'Gmail thread link' end,
      case when cardinality(d.deliverable_requested) = 0 then 'Deliverable requested' end,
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

revoke execute on function deal_missing(uuid) from public, anon;
grant execute on function deal_missing(uuid) to authenticated;

create or replace function set_commission_from_lead_type()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.lead_type is not null
     and (tg_op = 'INSERT' or new.lead_type is distinct from old.lead_type
          or new.commission_pct is null) then
    new.commission_source := case new.lead_type when 'referral' then 'agency_sourced' else 'organic' end;
    if tg_op = 'INSERT' or new.lead_type is distinct from old.lead_type or new.commission_pct is null then
      select case new.lead_type when 'referral' then s.commission_agency_pct else s.commission_organic_pct end
        into new.commission_pct
        from client_deal_settings s where s.client_id = new.client_id;
      new.commission_pct := coalesce(new.commission_pct, case new.lead_type when 'referral' then 30 else 20 end);
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function set_commission_from_lead_type() from public, anon, authenticated;

create trigger deals_commission_from_lead_type
  before insert or update of lead_type, commission_pct on deals
  for each row execute function set_commission_from_lead_type();

create or replace function creator_deal_metrics()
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
    -- Closed = reached Deal Made: the close date, or else the first move
    -- into Deal Made. Leads and deals lost before closing have none.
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
  where d.client_id in (select creator_client_ids());
$$;

revoke execute on function creator_deal_metrics() from public, anon;
grant execute on function creator_deal_metrics() to authenticated;
