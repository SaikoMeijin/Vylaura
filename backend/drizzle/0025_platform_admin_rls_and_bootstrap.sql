-- ---------------------------------------------------------------------------
--  1. Deny-all row level security, as on every other table.
--
--  The backend connects as service_role, which BYPASSES RLS, so this policy
--  never fires for the application. It defends the public anon key: if that key
--  is ever exposed in a client bundle, this table must not be readable with it.
--  A list of Vylaura's own administrators and their email addresses is exactly
--  the reconnaissance an attacker would want.
-- ---------------------------------------------------------------------------

alter table platform_admin enable row level security;

drop policy if exists platform_admin_deny_all on platform_admin;
create policy platform_admin_deny_all on platform_admin
  for all using (false) with check (false);

-- ---------------------------------------------------------------------------
--  2. The first platform administrator.
--
--  THIS IS THE BOOTSTRAP, AND IT IS DELIBERATELY A MIGRATION RATHER THAN AN API.
--
--  An endpoint that can create the first platform administrator is a backdoor,
--  however carefully it is written: it would be a route that mints unrestricted
--  provisioning access, reachable from the internet. So the first one is put
--  here, in version control, where it is reviewable and reproducible - which is
--  strictly better than the alternative of somebody pasting an INSERT into a
--  production SQL console with no record of it.
--
--  `supabase_uid` is left null on purpose. It binds to the Google identity on
--  first sign-in and is verified on every sign-in after that, exactly as for a
--  salon user, so a different Google account cannot later claim this address.
--
--  ON CONFLICT DO NOTHING so re-running against a database that already has the
--  row is harmless, and so a name changed later is not overwritten by a deploy.
-- ---------------------------------------------------------------------------

insert into platform_admin (email, name, is_active)
values ('gantiramapranav@gmail.com', 'Pranav Ganti', true)
on conflict (email) do nothing;
