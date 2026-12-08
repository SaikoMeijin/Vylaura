-- ---------------------------------------------------------------------------
--  Clears the way for the benefit-based membership model.
--
--  The old plan sold a blanket 15% off everything. That is removed outright,
--  not migrated: a percentage and an allowance are different products, and
--  there is no honest mapping between them.
--
--  Safe to delete rather than grandfather because no membership was ever sold
--  to a paying customer - the two rows here are test data, confirmed with the
--  client, who holds the authority to rewrite this.
--
--  Runs BEFORE the schema change on purpose. membership_plan.tier arrives NOT
--  NULL with no default, and adding that column to a table with rows in it
--  would fail.
-- ---------------------------------------------------------------------------

delete from membership;
--> statement-breakpoint
delete from membership_plan;
