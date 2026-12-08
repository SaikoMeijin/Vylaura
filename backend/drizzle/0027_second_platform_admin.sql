-- ---------------------------------------------------------------------------
--  A SECOND PLATFORM ADMINISTRATOR.
--
--  Added as a new migration rather than by editing 0025, which is already
--  applied. Drizzle tracks migrations by the timestamp in meta/_journal.json
--  and will never re-run a file it has seen, so an edit to 0025 would appear to
--  work locally and silently do nothing in production.
--
--  WHY TWO. The platform administrator is the only account that can provision a
--  franchise, and there is deliberately no API that can mint one - so a single
--  administrator is a single point of lockout. If that Google account is lost,
--  suspended, or its email is closed, nobody can onboard a salon again without
--  a hand-written INSERT against production. A second address removes that.
--
--  `supabase_uid` is left null, exactly as in 0025: it binds to the Google
--  identity on first sign-in and is verified on every sign-in after, so a
--  different Google account cannot later claim this address.
--
--  ON CONFLICT DO NOTHING so this is safe to replay and so a name corrected in
--  the UI later is not overwritten by a redeploy.
-- ---------------------------------------------------------------------------

insert into platform_admin (email, name, is_active)
values ('sanjanarana1816@gmail.com', 'Sanjana Rana', true)
on conflict (email) do nothing;
