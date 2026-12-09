-- Undo migrations 0010–0013 (Agency OS) and put the database back the way the
-- link page had it. Runs in one transaction: it all applies or none of it.
--
-- WARNING: this deletes every Agency OS row (deals, history, invoices, ...).
-- Use it only if the push breaks something, before the team starts using the
-- tracker. `npm run test:db` checks that the link page works after it runs.
--
-- After running it, clear the migration history so a later push re-applies:
--   npx supabase migration repair --status reverted 0010 0011 0012 0013 --remote=<project-ref>

begin;

-- The public link page goes back to reading every client.
drop policy if exists "Public can read clients with a link page" on clients;
drop policy if exists "Public can read clients" on clients;
create policy "Public can read clients" on clients for select using (true);

drop table if exists
  deal_changes, payments, invoices, stage_history, revision_items,
  revision_rounds, deal_checks, deliverable_posts, deliverables, deals,
  contacts, organizations, client_deal_settings, team_member_clients,
  team_members
  cascade;

drop function if exists
  move_deal(uuid, text, text, date, uuid, text, boolean),
  move_deliverable(uuid, text, text, date, uuid, text[], boolean),
  start_new_deliverable(),
  start_deliverables(uuid),
  deliverable_missing(uuid),
  deal_missing(uuid),
  recommended_film_date(uuid),
  default_deliverable_due(text, deliverables, deals),
  default_deal_due(text, deals),
  resolve_owner(uuid, text, uuid),
  deliverable_stage_owner_role(text, uuid),
  deal_stage_owner_role(text),
  blank(text),
  has_check(uuid, uuid, text),
  deal_is_archived(uuid),
  log_deal_change(),
  refuse_update(),
  stamp_revision_actor(),
  guard_deliverable_columns(),
  guard_deal_columns(),
  inherit_deal_scope(),
  touch_updated_at(),
  is_api_role(),
  agency_today(),
  can_access_client(uuid),
  is_team_member(),
  is_agency_admin(),
  current_member_role(),
  current_member_id()
  cascade;

-- The five clients 0012 added have no link-page rows, so they go cleanly.
delete from clients
where slug in ('benkimballai', 'kimballai', 'rye-tech', 'e5c4pe-tech', 'client-m')
  and not exists (select 1 from links l where l.client_id = clients.id)
  and not exists (select 1 from theme_settings t where t.client_id = clients.id);

alter table clients drop column if exists link_page_enabled;

commit;
