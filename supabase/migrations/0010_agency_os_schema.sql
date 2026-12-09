-- Agency OS core schema: deals, deliverables, gates' data, history and money.
-- See specs/003-agency-os-core.md and decisions/005-deal-stage-model.md.
--
-- Every deal table carries client_id (the tenant). Child rows copy client_id
-- from their deal in a trigger, so a row can never be filed under the wrong
-- client. Row-level security limits each team member to the clients they are
-- assigned to; agency admins see every client.
--
-- Stages only change through move_deal() / move_deliverable() (0011). A
-- trigger here refuses direct stage edits from the API roles.
--
-- Team members are seeded by hand in the SQL editor, never here: real names
-- and emails don't belong in this repo (AGENTS.md).

-- ---------------------------------------------------------------------------
-- Clients: public link page on/off
-- ---------------------------------------------------------------------------

alter table clients
  add column link_page_enabled boolean not null default false;

-- Existing clients already have live pages.
update clients set link_page_enabled = true;

-- ---------------------------------------------------------------------------
-- Team
-- ---------------------------------------------------------------------------

create table team_members (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  display_name text not null,
  role text not null check (role in (
    'admin', 'brand_manager', 'partnerships_coordinator', 'editing_manager',
    'editor', 'posting_assistant', 'creator'
  )),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table team_member_clients (
  team_member_id uuid not null references team_members(id) on delete cascade,
  client_id uuid not null references clients(id) on delete cascade,
  primary key (team_member_id, client_id)
);

create index team_member_clients_client_id_idx on team_member_clients (client_id);

-- ---------------------------------------------------------------------------
-- Access helpers (security definer so policies can read team tables)
-- ---------------------------------------------------------------------------

create or replace function current_member_id()
returns uuid
language sql stable security definer set search_path = public
as $$
  select id from team_members
  where email = lower(auth.jwt() ->> 'email') and active;
$$;

create or replace function current_member_role()
returns text
language sql stable security definer set search_path = public
as $$
  select role from team_members
  where email = lower(auth.jwt() ->> 'email') and active;
$$;

-- The link-page admin allowlist (0005) counts as agency admin too.
create or replace function is_agency_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select is_admin_email() or coalesce(current_member_role() = 'admin', false);
$$;

create or replace function is_team_member()
returns boolean
language sql stable security definer set search_path = public
as $$
  select is_agency_admin() or current_member_id() is not null;
$$;

create or replace function can_access_client(p_client_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select is_agency_admin() or exists (
    select 1 from team_member_clients tmc
    where tmc.client_id = p_client_id
      and tmc.team_member_id = current_member_id()
  );
$$;

-- The agency's calendar day (Learned Rule 5): due dates and "overdue" use
-- America/Denver, never UTC.
create or replace function agency_today()
returns date
language sql stable
as $$
  select (now() at time zone 'America/Denver')::date;
$$;

grant execute on function current_member_id(), current_member_role(),
  is_agency_admin(), is_team_member(), can_access_client(uuid), agency_today()
  to authenticated;

-- The public clients policy below calls is_team_member(), and Postgres checks
-- execute permission before evaluating it. Without this grant, every
-- anonymous visit to a public link page would fail. It returns false for
-- anon, so it reveals nothing.
grant execute on function is_team_member() to anon;

-- ---------------------------------------------------------------------------
-- Per-client deal settings
-- ---------------------------------------------------------------------------

create table client_deal_settings (
  client_id uuid primary key references clients(id) on delete cascade,
  script_owner_role text not null default 'brand_manager'
    check (script_owner_role in ('brand_manager', 'partnerships_coordinator', 'creator')),
  review_owner_role text not null default 'brand_manager'
    check (review_owner_role in ('brand_manager', 'partnerships_coordinator')),
  included_revision_rounds integer not null default 3 check (included_revision_rounds >= 0),
  extra_revision_fee numeric(12, 2),
  commission_organic_pct numeric(5, 2) not null default 20,
  commission_agency_pct numeric(5, 2) not null default 30,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Brands and contacts (shared across clients)
-- ---------------------------------------------------------------------------

create table organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type text not null default 'brand' check (type in ('brand', 'brand_agency')),
  website text,
  billing_name text,
  billing_email text,
  billing_address text,
  notes text,
  created_at timestamptz not null default now()
);

create unique index organizations_name_key on organizations (lower(name));

create table contacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references organizations(id) on delete set null,
  name text not null,
  email text,
  notes text,
  created_at timestamptz not null default now()
);

create index contacts_email_idx on contacts (lower(email));

-- ---------------------------------------------------------------------------
-- Deals (stages 1–4, in_production, 16–18)
-- ---------------------------------------------------------------------------

create table deals (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id) on delete restrict,
  title text not null,

  stage text not null default 'new_contact' check (stage in (
    'new_contact', 'negotiating', 'deal_made', 'awaiting_shipment',
    'in_production', 'ar', 'paid', 'lost'
  )),
  owner_role text,
  owner_member_id uuid references team_members(id) on delete set null,
  next_due_on date,
  -- Set when the deal reaches Paid or Lost. 30 days later it is archived:
  -- hidden from the board and read-only.
  closed_at timestamptz,

  -- 1 New Contact
  brand_org_id uuid references organizations(id) on delete set null,
  agency_org_id uuid references organizations(id) on delete set null,
  contact_id uuid references contacts(id) on delete set null,
  direction text check (direction in ('inbound', 'outbound')),
  channel text,
  gmail_thread_url text,
  deliverable_requested text,

  -- 2 Negotiating
  deliverables_agreed text,
  video_length text,
  rate numeric(12, 2),
  usage_rights text,
  usage_rights_none boolean not null default false,
  post_deadline date,
  payment_terms text,
  revision_limit integer check (revision_limit >= 0),
  extra_revision_fee numeric(12, 2),
  ad_codes_required boolean not null default false,
  ad_code_days integer,
  script_brand_approval_required boolean not null default false,

  -- 3 Deal Made
  contract_url text,
  no_contract boolean not null default false,
  deal_value numeric(12, 2),
  commission_source text check (commission_source in ('organic', 'agency_sourced')),
  commission_pct numeric(5, 2),
  -- Null means the agency itself. Drives reporting, never visibility.
  commission_attribution_member_id uuid references team_members(id) on delete set null,
  close_date date,
  physical_product boolean,

  -- 4 Awaiting Shipment
  tracking_number text,
  product_arrived_on date,

  -- 17 Paid
  commission_amount numeric(12, 2),
  payout_pending boolean not null default false,

  -- 18 Lost
  lost_reason text check (lost_reason in (
    'brand_silent', 'rate_too_low', 'not_a_fit', 'brand_cancelled',
    'creator_declined', 'other'
  )),
  lost_note text,

  notes text,
  external_ref text unique,  -- Notion page id for re-runnable imports
  import_source text,
  created_by uuid references team_members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index deals_client_id_stage_idx on deals (client_id, stage);
create index deals_owner_member_id_idx on deals (owner_member_id);

-- ---------------------------------------------------------------------------
-- Deliverables (stages 5–15, then complete)
-- ---------------------------------------------------------------------------

create table deliverables (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  client_id uuid not null references clients(id) on delete restrict,
  type text not null default 'long_form' check (type in (
    'long_form', 'midroll', 'short', 'ig_story', 'ig_reel', 'tiktok', 'other'
  )),
  label text,

  -- Null until the deal enters production. 'complete' means posting is
  -- finished (every live link saved); the deal moves to AR when all of its
  -- deliverables are complete.
  stage text check (stage in (
    'scripted', 'ready_to_film', 'sent_to_editing', 'editor_assigned',
    'draft_completed', 'bm_review', 'sent_to_brand', 'revision_refilm',
    'revision_edit', 'accepted', 'posted', 'complete'
  )),
  owner_role text,
  owner_member_id uuid references team_members(id) on delete set null,
  next_due_on date,
  editor_member_id uuid references team_members(id) on delete set null,

  -- 5 Scripted
  script_url text,
  scripted_on date,
  -- 6 Ready to be Filmed
  ready_on date,
  planned_film_on date,
  filmed_on date,
  footage_url text,
  -- 7–8 Editing
  draft_due_on date,
  draft_url text,
  -- 14 Accepted
  approval_email_url text,
  post_on date,
  final_file_url text,
  caption text,
  title text,
  required_platforms text[] not null default '{}',
  -- 15 Posted
  posted_on date,

  notes text,
  external_ref text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index deliverables_deal_id_idx on deliverables (deal_id);
create index deliverables_client_id_stage_idx on deliverables (client_id, stage);
create index deliverables_owner_member_id_idx on deliverables (owner_member_id);

create table deliverable_posts (
  id uuid primary key default gen_random_uuid(),
  deliverable_id uuid not null references deliverables(id) on delete cascade,
  deal_id uuid not null references deals(id) on delete cascade,
  client_id uuid not null references clients(id) on delete restrict,
  platform text not null,
  live_url text,
  ad_code text,
  ad_code_expires_on date,
  posted_on date,
  created_at timestamptz not null default now(),
  unique (deliverable_id, platform)
);

-- ---------------------------------------------------------------------------
-- Checkboxes on a gate ("first reply sent", QC checks, ...). A row means
-- checked, with who and when; unchecking deletes the row (and the audit
-- trigger keeps a record of it).
-- ---------------------------------------------------------------------------

create table deal_checks (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  deliverable_id uuid references deliverables(id) on delete cascade,
  client_id uuid not null references clients(id) on delete restrict,
  key text not null check (key in (
    -- deal
    'first_reply_sent', 'lead_fit', 'rate_approved', 'creator_notified',
    -- deliverable
    'script_requirements_covered', 'script_internal_approved',
    'script_brand_approved', 'footage_usable', 'qc_length',
    'qc_requirements', 'qc_disclosure', 'qc_links', 'draft_sent_to_brand',
    'links_emailed_to_brand'
  )),
  checked_by uuid references team_members(id) on delete set null
    default current_member_id(),
  checked_at timestamptz not null default now()
);

create unique index deal_checks_unique_key on deal_checks (
  deal_id, coalesce(deliverable_id, '00000000-0000-0000-0000-000000000000'::uuid), key
);

-- ---------------------------------------------------------------------------
-- Brand revision rounds (one row per round, per deliverable)
-- ---------------------------------------------------------------------------

create table revision_rounds (
  id uuid primary key default gen_random_uuid(),
  deliverable_id uuid not null references deliverables(id) on delete cascade,
  deal_id uuid not null references deals(id) on delete cascade,
  client_id uuid not null references clients(id) on delete restrict,
  round_number integer not null check (round_number >= 1),
  type text not null check (type in ('refilm_edit', 'edit_only')),
  requested_at timestamptz not null default now(),
  new_footage_url text,
  refilm_done_at timestamptz,
  revised_draft_url text,
  review_checked_at timestamptz,
  review_checked_by uuid references team_members(id) on delete set null,
  sent_back_at timestamptz,
  brand_replied_at timestamptz,
  billable boolean not null default false,
  created_by uuid references team_members(id) on delete set null,
  unique (deliverable_id, round_number)
);

create table revision_items (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references revision_rounds(id) on delete cascade,
  deal_id uuid not null references deals(id) on delete cascade,
  client_id uuid not null references clients(id) on delete restrict,
  text text not null,
  position integer not null default 0,
  addressed_at timestamptz,
  addressed_by uuid references team_members(id) on delete set null
);

create index revision_items_round_id_idx on revision_items (round_id);

-- ---------------------------------------------------------------------------
-- Stage history (append-only; written only by the move functions and import)
-- ---------------------------------------------------------------------------

create table stage_history (
  id bigint generated always as identity primary key,
  deal_id uuid not null references deals(id) on delete cascade,
  deliverable_id uuid references deliverables(id) on delete cascade,
  client_id uuid not null references clients(id) on delete restrict,
  from_stage text,
  to_stage text not null,
  moved_by uuid references team_members(id) on delete set null,
  moved_by_email text,
  source text not null default 'user'
    check (source in ('user', 'override', 'import', 'system')),
  note text,
  moved_at timestamptz not null default now()
);

create index stage_history_deal_id_idx on stage_history (deal_id, moved_at);

-- ---------------------------------------------------------------------------
-- Money
-- ---------------------------------------------------------------------------

create table invoices (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  client_id uuid not null references clients(id) on delete restrict,
  kind text not null default 'deal' check (kind in ('deal', 'extra_revision')),
  number text,
  url text,
  amount numeric(12, 2) not null check (amount >= 0),
  issued_on date,
  due_on date,
  provider text check (provider in ('mercury', 'paypal', 'quickbooks', 'other')),
  provider_other text,
  created_by uuid references team_members(id) on delete set null
    default current_member_id(),
  created_at timestamptz not null default now()
);

create index invoices_deal_id_idx on invoices (deal_id);

create table payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices(id) on delete cascade,
  deal_id uuid not null references deals(id) on delete cascade,
  client_id uuid not null references clients(id) on delete restrict,
  amount numeric(12, 2) not null check (amount > 0),
  received_on date not null,
  method text not null check (method in ('bank_transfer', 'paypal', 'other_platform')),
  method_other text,
  recorded_by uuid references team_members(id) on delete set null
    default current_member_id(),
  created_at timestamptz not null default now(),
  check (method <> 'other_platform' or length(trim(coalesce(method_other, ''))) > 0)
);

create index payments_invoice_id_idx on payments (invoice_id);

-- ---------------------------------------------------------------------------
-- Field-level change log (written by trigger; the data behind a later revert)
-- No foreign key to deals, so the record survives a deleted deal.
-- ---------------------------------------------------------------------------

create table deal_changes (
  id bigint generated always as identity primary key,
  client_id uuid not null,
  deal_id uuid not null,
  table_name text not null,
  row_id uuid not null,
  op text not null check (op in ('insert', 'update', 'delete')),
  field text,
  old_value jsonb,
  new_value jsonb,
  changed_by uuid,
  changed_by_email text,
  changed_at timestamptz not null default now()
);

create index deal_changes_deal_id_idx on deal_changes (deal_id, changed_at);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- True for the PostgREST API roles. The move functions run as their owner
-- (security definer), and imports run as service_role, so neither counts.
create or replace function is_api_role()
returns boolean
language sql stable
as $$
  select current_user in ('authenticated', 'anon');
$$;

create or replace function touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

grant execute on function is_api_role() to authenticated;

create trigger deals_touch before update on deals
  for each row execute function touch_updated_at();
create trigger deliverables_touch before update on deliverables
  for each row execute function touch_updated_at();
create trigger client_deal_settings_touch before update on client_deal_settings
  for each row execute function touch_updated_at();

-- Copy deal_id / client_id down from the parent so child rows can't be filed
-- under another client, whatever the API caller sends.
create or replace function inherit_deal_scope()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_table_name = 'deliverable_posts' then
    select deal_id into new.deal_id from deliverables where id = new.deliverable_id;
  elsif tg_table_name = 'revision_items' then
    select deal_id into new.deal_id from revision_rounds where id = new.round_id;
  elsif tg_table_name = 'payments' then
    select deal_id into new.deal_id from invoices where id = new.invoice_id;
  elsif tg_table_name in ('deal_checks', 'revision_rounds') then
    -- Nested, not "and": PL/pgSQL doesn't short-circuit, and other tables
    -- have no deliverable_id column.
    if new.deliverable_id is not null then
      select deal_id into new.deal_id from deliverables where id = new.deliverable_id;
    end if;
  end if;

  select client_id into new.client_id from deals where id = new.deal_id;
  if new.client_id is null then
    raise exception 'Parent deal not found for %', tg_table_name;
  end if;
  return new;
end;
$$;

create trigger deliverables_scope before insert or update of deal_id, client_id on deliverables
  for each row execute function inherit_deal_scope();
create trigger deliverable_posts_scope before insert or update on deliverable_posts
  for each row execute function inherit_deal_scope();
create trigger deal_checks_scope before insert or update on deal_checks
  for each row execute function inherit_deal_scope();
create trigger revision_rounds_scope before insert or update of deal_id, deliverable_id, client_id on revision_rounds
  for each row execute function inherit_deal_scope();
create trigger revision_items_scope before insert or update of round_id, deal_id, client_id on revision_items
  for each row execute function inherit_deal_scope();
create trigger invoices_scope before insert or update of deal_id, client_id on invoices
  for each row execute function inherit_deal_scope();
create trigger payments_scope before insert or update of invoice_id, deal_id, client_id on payments
  for each row execute function inherit_deal_scope();

-- API callers can't set or change a stage, close date or client directly.
create or replace function guard_deal_columns()
returns trigger language plpgsql as $$
begin
  if not is_api_role() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.stage := 'new_contact';
    new.closed_at := null;
    new.created_by := current_member_id();
    return new;
  end if;
  if new.stage is distinct from old.stage
     or new.closed_at is distinct from old.closed_at
     or new.owner_role is distinct from old.owner_role
     or new.client_id is distinct from old.client_id then
    raise exception 'Stage, owner role, close date and client change only through move_deal()';
  end if;
  return new;
end;
$$;

create trigger deals_guard before insert or update on deals
  for each row execute function guard_deal_columns();

create or replace function guard_deliverable_columns()
returns trigger language plpgsql as $$
begin
  if not is_api_role() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    -- 0011's start_deliverable trigger sets the stage when the deal is
    -- already in production.
    new.stage := null;
    new.owner_role := null;
    return new;
  end if;
  if new.stage is distinct from old.stage
     or new.owner_role is distinct from old.owner_role
     or new.deal_id is distinct from old.deal_id then
    raise exception 'Deliverable stage changes only through move_deliverable()';
  end if;
  return new;
end;
$$;

create trigger deliverables_guard before insert or update on deliverables
  for each row execute function guard_deliverable_columns();

-- Stamp who addressed a revision item / checked a revised draft.
-- Not security definer: is_api_role() must see the real caller.
create or replace function stamp_revision_actor()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'revision_items' then
    if new.addressed_at is distinct from old.addressed_at then
      new.addressed_by := case when new.addressed_at is null then null else current_member_id() end;
    end if;
  elsif tg_table_name = 'revision_rounds' then
    if new.review_checked_at is distinct from old.review_checked_at then
      new.review_checked_by := case when new.review_checked_at is null then null else current_member_id() end;
    end if;
    -- Round dates are stamped by move_deliverable(), not typed in.
    if is_api_role() and (
         new.requested_at is distinct from old.requested_at
      or new.refilm_done_at is distinct from old.refilm_done_at
      or new.sent_back_at is distinct from old.sent_back_at
      or new.brand_replied_at is distinct from old.brand_replied_at
      or new.round_number is distinct from old.round_number
      or new.billable is distinct from old.billable) then
      raise exception 'Revision round dates are stamped by stage moves';
    end if;
  end if;
  return new;
end;
$$;

create trigger revision_items_actor before update on revision_items
  for each row execute function stamp_revision_actor();
create trigger revision_rounds_actor before update on revision_rounds
  for each row execute function stamp_revision_actor();

-- History can't be rewritten, even by the move functions.
create or replace function refuse_update()
returns trigger language plpgsql as $$
begin
  raise exception '% is append-only', tg_table_name;
end;
$$;

create trigger stage_history_append_only before update on stage_history
  for each row execute function refuse_update();
create trigger deal_changes_append_only before update on deal_changes
  for each row execute function refuse_update();

-- Field-level audit: one deal_changes row per changed field.
create or replace function log_deal_change()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  old_row jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  new_row jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  any_row jsonb := coalesce(new_row, old_row);
  v_deal_id uuid := case when tg_table_name = 'deals'
                         then (any_row ->> 'id')::uuid
                         else (any_row ->> 'deal_id')::uuid end;
  v_member uuid := current_member_id();
  v_email text := coalesce(auth.jwt() ->> 'email', 'system');
  k text;
begin
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(new_row) loop
      if k in ('updated_at', 'created_at') then
        continue;
      end if;
      if (old_row -> k) is distinct from (new_row -> k) then
        insert into deal_changes (client_id, deal_id, table_name, row_id, op, field,
                                  old_value, new_value, changed_by, changed_by_email)
        values ((any_row ->> 'client_id')::uuid, v_deal_id, tg_table_name,
                (any_row ->> 'id')::uuid, 'update', k, old_row -> k, new_row -> k,
                v_member, v_email);
      end if;
    end loop;
  else
    insert into deal_changes (client_id, deal_id, table_name, row_id, op,
                              old_value, new_value, changed_by, changed_by_email)
    values ((any_row ->> 'client_id')::uuid, v_deal_id, tg_table_name,
            (any_row ->> 'id')::uuid, lower(tg_op), old_row, new_row,
            v_member, v_email);
  end if;
  return null;
end;
$$;

create trigger deals_audit after insert or update or delete on deals
  for each row execute function log_deal_change();
create trigger deliverables_audit after insert or update or delete on deliverables
  for each row execute function log_deal_change();
create trigger deliverable_posts_audit after insert or update or delete on deliverable_posts
  for each row execute function log_deal_change();
create trigger deal_checks_audit after insert or update or delete on deal_checks
  for each row execute function log_deal_change();
create trigger revision_rounds_audit after insert or update or delete on revision_rounds
  for each row execute function log_deal_change();
create trigger revision_items_audit after insert or update or delete on revision_items
  for each row execute function log_deal_change();
create trigger invoices_audit after insert or update or delete on invoices
  for each row execute function log_deal_change();
create trigger payments_audit after insert or update or delete on payments
  for each row execute function log_deal_change();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

-- Hide clients whose link page is off from the public; the team still sees
-- them. Replaces the 0001 "read everything" policy.
drop policy "Public can read clients" on clients;
create policy "Public can read clients with a link page" on clients
  for select using (link_page_enabled or is_team_member());

-- Paid or Lost more than 30 days ago: archived and read-only.
create or replace function deal_is_archived(p_deal_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select closed_at < now() - interval '30 days' from deals where id = p_deal_id),
    false
  );
$$;

grant execute on function deal_is_archived(uuid) to authenticated;

alter table team_members enable row level security;
alter table team_member_clients enable row level security;
alter table client_deal_settings enable row level security;
alter table organizations enable row level security;
alter table contacts enable row level security;
alter table deals enable row level security;
alter table deliverables enable row level security;
alter table deliverable_posts enable row level security;
alter table deal_checks enable row level security;
alter table revision_rounds enable row level security;
alter table revision_items enable row level security;
alter table stage_history enable row level security;
alter table invoices enable row level security;
alter table payments enable row level security;
alter table deal_changes enable row level security;

create policy "Team reads team members" on team_members
  for select using (is_team_member());
create policy "Admins manage team members" on team_members
  for all using (is_agency_admin()) with check (is_agency_admin());

create policy "Team reads client assignments" on team_member_clients
  for select using (is_team_member());
create policy "Admins manage client assignments" on team_member_clients
  for all using (is_agency_admin()) with check (is_agency_admin());

create policy "Team reads client deal settings" on client_deal_settings
  for select using (can_access_client(client_id));
create policy "Admins manage client deal settings" on client_deal_settings
  for all using (is_agency_admin()) with check (is_agency_admin());

create policy "Team reads organizations" on organizations
  for select using (is_team_member());
create policy "Team adds organizations" on organizations
  for insert with check (is_team_member());
create policy "Team edits organizations" on organizations
  for update using (is_team_member()) with check (is_team_member());
create policy "Admins delete organizations" on organizations
  for delete using (is_agency_admin());

create policy "Team reads contacts" on contacts
  for select using (is_team_member());
create policy "Team adds contacts" on contacts
  for insert with check (is_team_member());
create policy "Team edits contacts" on contacts
  for update using (is_team_member()) with check (is_team_member());
create policy "Admins delete contacts" on contacts
  for delete using (is_agency_admin());

create policy "Team reads deals" on deals
  for select using (can_access_client(client_id));
create policy "Team adds deals" on deals
  for insert with check (can_access_client(client_id));
create policy "Team edits open deals" on deals
  for update using (can_access_client(client_id) and not deal_is_archived(id))
  with check (can_access_client(client_id));
create policy "Admins delete deals" on deals
  for delete using (is_agency_admin());

-- Child tables: read within your clients; write while the deal isn't archived.
create policy "Team reads deliverables" on deliverables
  for select using (can_access_client(client_id));
create policy "Team adds deliverables" on deliverables
  for insert with check (can_access_client(client_id) and not deal_is_archived(deal_id));
create policy "Team edits deliverables" on deliverables
  for update using (can_access_client(client_id) and not deal_is_archived(deal_id))
  with check (can_access_client(client_id));
create policy "Team removes deliverables" on deliverables
  for delete using (can_access_client(client_id) and not deal_is_archived(deal_id));

create policy "Team reads posts" on deliverable_posts
  for select using (can_access_client(client_id));
create policy "Team writes posts" on deliverable_posts
  for all using (can_access_client(client_id) and not deal_is_archived(deal_id))
  with check (can_access_client(client_id) and not deal_is_archived(deal_id));

create policy "Team reads checks" on deal_checks
  for select using (can_access_client(client_id));
-- Only a Brand Manager or admin can approve the rate.
create policy "Team ticks checks" on deal_checks
  for insert with check (
    can_access_client(client_id) and not deal_is_archived(deal_id)
    and (key <> 'rate_approved'
         or is_agency_admin() or current_member_role() = 'brand_manager')
  );
create policy "Team unticks checks" on deal_checks
  for delete using (
    can_access_client(client_id) and not deal_is_archived(deal_id)
    and (key <> 'rate_approved'
         or is_agency_admin() or current_member_role() = 'brand_manager')
  );

-- Rounds are created by move_deliverable(); the team fills in their links.
create policy "Team reads revision rounds" on revision_rounds
  for select using (can_access_client(client_id));
create policy "Team edits revision rounds" on revision_rounds
  for update using (can_access_client(client_id) and not deal_is_archived(deal_id))
  with check (can_access_client(client_id));

create policy "Team reads revision items" on revision_items
  for select using (can_access_client(client_id));
create policy "Team writes revision items" on revision_items
  for all using (can_access_client(client_id) and not deal_is_archived(deal_id))
  with check (can_access_client(client_id) and not deal_is_archived(deal_id));

create policy "Team reads stage history" on stage_history
  for select using (can_access_client(client_id));

create policy "Team reads invoices" on invoices
  for select using (can_access_client(client_id));
create policy "Team writes invoices" on invoices
  for all using (can_access_client(client_id) and not deal_is_archived(deal_id))
  with check (can_access_client(client_id) and not deal_is_archived(deal_id));

create policy "Team reads payments" on payments
  for select using (can_access_client(client_id));
create policy "Team writes payments" on payments
  for all using (can_access_client(client_id) and not deal_is_archived(deal_id))
  with check (can_access_client(client_id) and not deal_is_archived(deal_id));

create policy "Team reads change log" on deal_changes
  for select using (can_access_client(client_id));

-- No anon access to any Agency OS table. Revoke first in case the project's
-- default privileges granted everything on create.
revoke all on table
  team_members, team_member_clients, client_deal_settings, organizations,
  contacts, deals, deliverables, deliverable_posts, deal_checks,
  revision_rounds, revision_items, stage_history, invoices, payments,
  deal_changes
  from anon, authenticated;

grant select, insert, update, delete on table
  team_members, team_member_clients, client_deal_settings, organizations,
  contacts, deals, deliverables, deliverable_posts, deal_checks,
  revision_rounds, revision_items, invoices, payments
  to authenticated, service_role;
grant select on table stage_history, deal_changes to authenticated;
grant select, insert, delete on table stage_history, deal_changes to service_role;
