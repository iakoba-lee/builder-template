-- Tighten who can call the Agency OS functions (Supabase security advisor,
-- 2026-12-09). This project grants every new function to anon and
-- authenticated by default, so 0010–0011's helpers were callable by anyone
-- through /rest/v1/rpc.
--
-- Rules:
-- - anon keeps only is_team_member(), because the public clients policy
--   calls it. Without it, every public link page would fail.
-- - Trigger functions and internal helpers (only called inside security
--   definer functions) can't be called by API roles at all. Triggers still
--   fire: Postgres checks EXECUTE when a trigger is created, not when it runs.
-- - authenticated keeps what RLS policies, column defaults, invoker triggers
--   and the app call directly.
-- Link-page functions from 0005 (is_admin_email) are left alone: the 0005
-- policies call it for anon reads of links.

-- Internal helpers and trigger functions: no API access.
revoke execute on function
  default_deal_due(text, deals),
  default_deliverable_due(text, deliverables, deals),
  resolve_owner(uuid, text, uuid),
  deliverable_stage_owner_role(text, uuid),
  deal_stage_owner_role(text),
  start_deliverables(uuid),
  start_new_deliverable(),
  inherit_deal_scope(),
  log_deal_change(),
  guard_deal_columns(),
  guard_deliverable_columns(),
  stamp_revision_actor(),
  refuse_update(),
  touch_updated_at()
  from public, anon, authenticated;

-- Called by signed-in users (policies, defaults, gate checks, the app):
-- authenticated only.
revoke execute on function
  current_member_id(),
  current_member_role(),
  is_agency_admin(),
  can_access_client(uuid),
  deal_is_archived(uuid),
  has_check(uuid, uuid, text),
  blank(text),
  is_api_role(),
  agency_today(),
  deal_missing(uuid),
  deliverable_missing(uuid),
  recommended_film_date(uuid),
  move_deal(uuid, text, text, date, uuid, text, boolean),
  move_deliverable(uuid, text, text, date, uuid, text[], boolean)
  from public, anon;

grant execute on function
  current_member_id(),
  current_member_role(),
  is_agency_admin(),
  can_access_client(uuid),
  deal_is_archived(uuid),
  has_check(uuid, uuid, text),
  blank(text),
  is_api_role(),
  agency_today(),
  deal_missing(uuid),
  deliverable_missing(uuid),
  recommended_film_date(uuid),
  move_deal(uuid, text, text, date, uuid, text, boolean),
  move_deliverable(uuid, text, text, date, uuid, text[], boolean)
  to authenticated;

-- The public clients policy needs this one.
revoke execute on function is_team_member() from public;
grant execute on function is_team_member() to anon, authenticated;
