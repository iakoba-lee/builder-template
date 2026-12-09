-- Agency OS: the six creator clients and their deal settings, and the
-- existing link-page admins as Agency OS admins.
--
-- New clients start with their public link page off (decision 006).
-- "Client M" is a placeholder: that creator works under their personal name,
-- which stays out of this repo. Rename the row in the Supabase dashboard.
--
-- Settings follow the stage doc's examples: Custom Adventurist's scripts are
-- written by the Brand Manager, Kimball AI's by the Partnerships Coordinator.
-- Everything else starts on the defaults; change them on the client settings
-- page.
--
-- Team members (other than the admins copied below) are added by hand:
--   insert into team_members (email, display_name, role)
--     values ('person@example.com', 'First name', 'partnerships_coordinator');
--   insert into team_member_clients (team_member_id, client_id)
--     select tm.id, c.id from team_members tm, clients c
--     where tm.email = 'person@example.com' and c.slug in ('customadventurist', ...);

insert into clients (slug, name, link_page_enabled) values
  ('benkimballai', 'Ben Kimball AI', false),
  ('kimballai', 'Kimball AI', false),
  ('rye-tech', 'Rye-Tech', false),
  ('e5c4pe-tech', 'e5c4pe tech', false),
  ('client-m', 'Client M', false)
on conflict (slug) do nothing;

insert into client_deal_settings (client_id)
select id from clients
on conflict (client_id) do nothing;

update client_deal_settings s set script_owner_role = 'brand_manager'
from clients c where c.id = s.client_id and c.slug = 'customadventurist';

update client_deal_settings s set script_owner_role = 'partnerships_coordinator'
from clients c where c.id = s.client_id and c.slug = 'kimballai';

-- The link-page allowlist becomes the Admin role. The display name starts as
-- the email's local part; change it in the dashboard.
insert into team_members (email, display_name, role)
select lower(email), split_part(email, '@', 1), 'admin' from admin_emails
on conflict (email) do nothing;
