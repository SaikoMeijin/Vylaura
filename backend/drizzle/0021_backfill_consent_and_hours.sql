-- ---------------------------------------------------------------------------
--  1. Existing customers are treated as having consented at the counter.
--
--  Every customer already in the system gave their number to a salon on the
--  same understanding as every customer added from today: that the salon would
--  send their bill and tell them about offers. The opt-in record now written at
--  creation did not exist when these rows were made, so without this backfill
--  the entire existing customer base would sit at "unknown" and no campaign
--  could reach anybody.
--
--  Timestamped to the row's own creation rather than to now(), because that is
--  when the number was actually handed over and it is the honest answer if Meta
--  ever asks when consent was given.
--
--  Source 'import' rather than 'counter', so these are distinguishable from
--  consent captured by the new flow. Anyone auditing this can tell exactly
--  which rows were backfilled and which were asked for directly.
--
--  ANYONE WHO HAS ALREADY OPTED OUT IS LEFT ALONE. The WHERE clause skips them,
--  and the application treats an opt-out as winning regardless - a backfill
--  that quietly re-subscribed people who had asked to be left alone would be
--  the worst possible outcome of this change.
-- ---------------------------------------------------------------------------

update customer
   set marketing_opt_in_at     = created_at,
       marketing_opt_in_source = 'import'
 where marketing_opt_in_at  is null
   and marketing_opt_out_at is null
   and deleted_at           is null;

-- ---------------------------------------------------------------------------
--  2. Salon opening hours move to 06:00-22:00.
--
--  Only rows still carrying the old shipped default are touched. A branch whose
--  owner has already set its own hours keeps them; overwriting a deliberate
--  choice with a new default would be a silent regression for that branch.
-- ---------------------------------------------------------------------------

update branch
   set settings = jsonb_set(
         settings,
         '{operatingHours}',
         '{"open":"06:00","close":"22:00"}'::jsonb,
         true
       )
 where settings -> 'operatingHours' ->> 'open'  = '10:00'
   and settings -> 'operatingHours' ->> 'close' = '21:00';

--  Branches created before operating hours existed have no key at all.
update branch
   set settings = jsonb_set(
         settings,
         '{operatingHours}',
         '{"open":"06:00","close":"22:00"}'::jsonb,
         true
       )
 where settings -> 'operatingHours' is null;
