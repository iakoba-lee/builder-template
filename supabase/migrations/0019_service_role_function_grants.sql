-- The service role (server-only key, used by the Notion importer and admin
-- scripts) needs to run the functions that triggers and column defaults call:
-- is_api_role(), current_member_id(), blank() and so on. 0010–0018 granted
-- them to signed-in users only, and this project doesn't grant new functions
-- to service_role by default, so the first import failed with "permission
-- denied for function is_api_role".
--
-- The service role already bypasses row-level security and can read every
-- table, so letting it call our functions adds no new access. This is the
-- Supabase default for service_role. anon and authenticated grants are not
-- touched.

grant execute on all functions in schema public to service_role;

-- Functions added by later migrations get it automatically.
alter default privileges in schema public grant execute on functions to service_role;
