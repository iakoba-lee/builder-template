-- "Deliverable requested" becomes a list picked from fixed options (keys like
-- 'long_form', 'short_tiktok', 'ad_code_30'; labels live in
-- lib/agency-os/stages.ts), so deals can be counted by what was asked for.
-- Any free text already typed is kept as a one-item list.

alter table deals
  alter column deliverable_requested type text[]
  using case
    when deliverable_requested is null or length(trim(deliverable_requested)) = 0 then '{}'::text[]
    else array[deliverable_requested]
  end;

alter table deals
  alter column deliverable_requested set default '{}',
  alter column deliverable_requested set not null;

-- New Contact's gate now checks that at least one option is picked.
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

-- create or replace keeps existing grants, but restate them so this file
-- stands on its own (0013's rules: signed-in users only).
revoke execute on function deal_missing(uuid) from public, anon;
grant execute on function deal_missing(uuid) to authenticated;
