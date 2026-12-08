-- ---------------------------------------------------------------------------
--  RLS deny-all, applied to EVERY table in public - present and future.
--
--  Migration 0002 listed the twenty tables by name, which meant service_category
--  shipped without RLS the moment it was added. This version enumerates the
--  catalog instead, so a new table can never be forgotten. Re-running it is
--  harmless: ENABLE ROW LEVEL SECURITY is idempotent.
--
--  Reminder on what this does and does not do: it does NOT protect against a
--  missing WHERE clause in this codebase - the backend connects with a role
--  that bypasses RLS, and tenant scoping is the repo layer's job, proven by
--  the isolation test. What it DOES protect is the public anon key, which
--  ships inside the frontend bundle.
--
--  Still deliberately not FORCE - that would apply to the table owner too and
--  break the backend.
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
