-- Let each team member update their own display name, and keep team_members.email
-- in sync when Supabase Auth changes the signed-in user's email (after any
-- confirmation flow). Role and active stay admin-only via existing RLS.

create or replace function update_own_display_name(p_display_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  mid uuid := current_member_id();
  cleaned text := trim(p_display_name);
begin
  if mid is null then
    raise exception 'Not a team member';
  end if;
  if cleaned is null or length(cleaned) = 0 then
    raise exception 'Display name is required';
  end if;
  update team_members
  set display_name = cleaned
  where id = mid;
end;
$$;

revoke execute on function update_own_display_name(text) from public, anon;
grant execute on function update_own_display_name(text) to authenticated;

-- When auth.users.email changes (including after confirmation), mirror it onto
-- the matching team_members row so JWT email lookup keeps working.
create or replace function sync_team_member_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is distinct from old.email
     and old.email is not null
     and new.email is not null then
    update team_members
    set email = lower(new.email)
    where email = lower(old.email);
  end if;
  return new;
end;
$$;

revoke execute on function sync_team_member_email() from public, anon, authenticated;

-- auth.users exists on hosted Supabase; the in-memory test harness stubs only
-- auth.jwt helpers, so skip the trigger there.
do $$
begin
  if to_regclass('auth.users') is not null then
    drop trigger if exists on_auth_user_email_changed on auth.users;
    create trigger on_auth_user_email_changed
      after update of email on auth.users
      for each row
      execute function public.sync_team_member_email();
  end if;
end $$;
