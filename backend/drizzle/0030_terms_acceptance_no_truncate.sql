-- ---------------------------------------------------------------------------
--  CLOSING THE HOLE THE ROW-LEVEL TRIGGER LEAVES OPEN.
--
--  0029 blocks UPDATE and DELETE with a BEFORE ... FOR EACH ROW trigger. That
--  is exactly as much as a row-level trigger can do, and TRUNCATE does not fire
--  one - it is a statement that removes every row without touching any of them
--  individually. So the whole acceptance record could still be destroyed by a
--  single statement in a SQL console, which is precisely the outcome the
--  append-only rule exists to prevent.
--
--  Found by testing the 0029 trigger rather than trusting it: UPDATE and DELETE
--  were correctly refused, and then TRUNCATE cleaned the test row anyway.
--
--  A statement-level BEFORE TRUNCATE trigger closes it. As with 0029 this is
--  removable by someone determined enough, and that is fine - the goal is that
--  destroying this evidence cannot happen by accident, habit, or a tidy-up, and
--  that doing it deliberately leaves a trace.
-- ---------------------------------------------------------------------------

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
--> statement-breakpoint

drop trigger if exists terms_acceptance_no_truncate on terms_acceptance;
create trigger terms_acceptance_no_truncate
  before truncate on terms_acceptance
  for each statement execute function terms_acceptance_no_truncate();
