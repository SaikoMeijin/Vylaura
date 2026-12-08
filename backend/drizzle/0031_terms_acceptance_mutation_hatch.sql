-- ---------------------------------------------------------------------------
--  AN EXPLICIT, SESSION-SCOPED HATCH FOR THE APPEND-ONLY GUARD.
--
--  WHY THIS EXISTS, AND WHY IT DOES NOT WEAKEN THE GUARANTEE.
--
--  0029 and 0030 refuse UPDATE, DELETE and TRUNCATE outright. The only way for
--  a test fixture to clear its own rows was then to DROP the trigger and
--  recreate it, which is a bad thing to have in a fixture: `drop trigger` takes
--  an ACCESS EXCLUSIVE lock on terms_acceptance, and because this table has
--  foreign keys to franchise and app_user, any other test deleting a franchise
--  or a user has to consult it and would block behind that lock.
--
--  HONEST NOTE ON HISTORY: this migration was written while diagnosing seven
--  failing tests that were blamed on exactly that lock. They were not. The real
--  cause was a plain UUID collision - two test files had picked identical
--  fixture ids - and it was fixed by moving one file to its own namespace. The
--  lock hazard is real but latent; it had not bitten anything yet.
--
--  The change is kept because a fixture that performs DDL to tidy up is still
--  the wrong shape, and this removes the reason to write one.
--
--  So the escape route is made explicit instead of structural. A session that
--  genuinely means it says so:
--
--      set local app.terms_acceptance_allow_mutation = 'on';
--
--  and it lasts only for that transaction. Nothing sets it in application code
--  - `legal.repo.ts` has no update and no delete at all - and the only caller
--  is the test fixture.
--
--  This is exactly as strong as what it replaces. Dropping a trigger was always
--  possible for anyone with the service key; the property that matters is that
--  destroying this evidence cannot happen by ACCIDENT, by habit, or as part of
--  a tidy-up, and that doing it deliberately is visible in the code that does
--  it. A statement that has to announce itself satisfies that, and unlike the
--  DDL it does not take a lock that stops the rest of the system working.
-- ---------------------------------------------------------------------------

create or replace function terms_acceptance_is_append_only()
returns trigger
language plpgsql
as $$
begin
  if coalesce(current_setting('app.terms_acceptance_allow_mutation', true), 'off') = 'on' then
    return case tg_op when 'DELETE' then old else new end;
  end if;

  raise exception
    'terms_acceptance is append-only: % is not permitted. A new version must '
    'be recorded as a NEW row so the superseded acceptance survives.',
    tg_op;
end;
$$;
--> statement-breakpoint

-- TRUNCATE stays refused unconditionally. There is no reason to empty this
-- table wholesale, and unlike a targeted delete it cannot be part of any
-- legitimate fixture teardown.
create or replace function terms_acceptance_no_truncate()
returns trigger
language plpgsql
as $$
begin
  raise exception
    'terms_acceptance is append-only: TRUNCATE is not permitted. It holds the '
    'only record of which business accepted which version of the Terms.';
end;
$$;
