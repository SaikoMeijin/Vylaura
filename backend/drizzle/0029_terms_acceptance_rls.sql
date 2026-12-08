-- ---------------------------------------------------------------------------
--  Deny-all row level security, as on every other table.
--
--  The backend connects as service_role, which BYPASSES RLS, so this policy
--  never fires for the application. It defends the public anon key: if that key
--  is ever exposed in a client bundle, this table must not be readable with it.
--  A list of which businesses accepted what, when, and from which IP address is
--  both commercially sensitive and personal data about named individuals.
-- ---------------------------------------------------------------------------

alter table terms_acceptance enable row level security;

drop policy if exists terms_acceptance_deny_all on terms_acceptance;
create policy terms_acceptance_deny_all on terms_acceptance
  for all using (false) with check (false);
--> statement-breakpoint

-- ---------------------------------------------------------------------------
--  APPEND ONLY, ENFORCED BY THE DATABASE AND NOT ONLY BY CONVENTION.
--
--  The value of this table is that a superseded acceptance survives beside the
--  one that replaced it. An UPDATE or a DELETE would destroy exactly the
--  evidence it exists to hold, and "we agreed not to write that query" is not a
--  guarantee - it is a habit, and habits do not survive a refactor or somebody
--  clearing test rows out of a console at 11pm.
--
--  service_role bypasses RLS but it does NOT bypass a trigger, so this holds
--  for the application, for a dashboard SQL editor, and for anyone with the
--  service key. Dropping the trigger is possible, but it is a deliberate act
--  that leaves a trace, which is the point.
-- ---------------------------------------------------------------------------

create or replace function terms_acceptance_is_append_only()
returns trigger
language plpgsql
as $$
begin
  raise exception
    'terms_acceptance is append-only: % is not permitted. A new version must '
    'be recorded as a NEW row so the superseded acceptance survives.',
    tg_op;
end;
$$;
--> statement-breakpoint

drop trigger if exists terms_acceptance_no_update on terms_acceptance;
create trigger terms_acceptance_no_update
  before update or delete on terms_acceptance
  for each row execute function terms_acceptance_is_append_only();
