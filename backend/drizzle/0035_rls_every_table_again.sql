-- ---------------------------------------------------------------------------
--  RLS deny-all, swept across EVERY table in public a second time.
--
--  0007 enumerated the catalog so that a new table could never be forgotten -
--  but it only covers the tables that existed when it ran. whatsapp_campaign
--  was created afterwards, in 0009, and nothing ever enabled RLS on it or
--  revoked anon/authenticated. On Supabase, a table created in public inherits
--  default grants to those roles, so it was readable and writable with the
--  public anon key that ships in the frontend bundle. The Privacy Policy states
--  that RLS is on for every table; this makes that true again.
--
--  The same sweep as 0007, so it also catches any other table added since
--  without its own RLS statement. Re-running it is harmless: ENABLE ROW LEVEL
--  SECURITY is idempotent and revoking an absent grant is a no-op.
--
--  Still deliberately not FORCE - that would apply to the table owner too and
--  break the backend, which connects as service_role and bypasses RLS anyway.
--
--  A table added after this migration still needs its own
--      alter table ... enable row level security;
--      revoke all on ... from anon, authenticated;
--  `npm run db:verify` prints how many tables have RLS enabled; after this
--  migration that should equal the number of tables in the schema.
-- ---------------------------------------------------------------------------

do $$
declare r record;
begin
  for r in
    select tablename from pg_tables
     where schemaname = 'public'
       and tablename <> '__drizzle_migrations'
  loop
    execute format('alter table public.%I enable row level security', r.tablename);
    execute format('revoke all on public.%I from anon, authenticated', r.tablename);
  end loop;
end $$;
