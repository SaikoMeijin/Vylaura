-- ---------------------------------------------------------------------------
--  Finishes the benefit-based membership: constraints, RLS, and the three
--  tiers themselves.
--
--  Separate from 0011 because that migration introduces the 'membership' value
--  on invoice_item_type, and Postgres refuses to USE a new enum value in the
--  same transaction that adds it. The CHECK below uses it, so it has to live
--  one migration later.
-- ---------------------------------------------------------------------------

--  A membership line points at a plan, and at nothing in the catalogue.
--
--  item_type is compared AS TEXT throughout. 'membership' is added to the
--  invoice_item_type enum one migration earlier, and Postgres refuses to use a
--  newly added enum value in the same transaction that added it (55P04) - which
--  is exactly what happens, because the migrator runs every pending file in one
--  transaction. Casting to text compares strings and never references the
--  uncommitted value.
alter table invoice_item drop constraint if exists invoice_item_one_ref;
--> statement-breakpoint
alter table invoice_item
  add constraint invoice_item_one_ref
  check (
       (item_type::text = 'service'    and service_id is not null and product_id is null and membership_plan_id is null)
    or (item_type::text = 'product'    and product_id is not null and service_id is null and combo_id is null and membership_plan_id is null)
    or (item_type::text = 'combo'      and combo_id   is not null and membership_plan_id is null)
    or (item_type::text = 'membership' and membership_plan_id is not null
        and service_id is null and product_id is null and combo_id is null)
  );
--> statement-breakpoint

--  Selling a plan is not performing a service, so it earns nobody commission.
alter table invoice_item drop constraint if exists invoice_item_product_no_commission;
--> statement-breakpoint
alter table invoice_item
  add constraint invoice_item_no_commission_on_goods
  check (item_type::text not in ('product', 'membership') or commission_amount = 0);
--> statement-breakpoint

--  Drizzle cannot express this FK without a circular import between the
--  billing and membership schema files, so it is declared here instead. The
--  integrity is the database's job either way.
alter table invoice_item drop constraint if exists invoice_item_membership_plan_fk;
--> statement-breakpoint
alter table invoice_item
  add constraint invoice_item_membership_plan_fk
  foreign key (membership_plan_id) references membership_plan(id);
--> statement-breakpoint

--  A benefit can only ever cover a positive amount.
alter table membership_redemption
  add constraint membership_redemption_amount_positive check (amount >= 0);
--> statement-breakpoint

--  Counters can never go negative, whatever a bug upstream tries.
alter table membership
  add constraint membership_counters_non_negative
  check (
    haircuts_remaining >= 0
    and standard_picks_remaining >= 0
    and premium_picks_remaining >= 0
  );
--> statement-breakpoint

--  Same deny-all posture as every other table. See 0007.
alter table public.membership_redemption enable row level security;
--> statement-breakpoint
revoke all on public.membership_redemption from anon, authenticated;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
--  THE THREE TIERS.
--
--  Prices, durations and benefit counts are the client's final specification -
--  Silver 349, Gold 549, Royal 899, all 60 days. Do not adjust them to make a
--  margin calculation work; the pricing lever is the ALLOWANCE columns, which
--  cap what the salon gives away per redemption.
--
--  Seeded per franchise so a second chain gets them on day one.
-- ---------------------------------------------------------------------------
insert into membership_plan (
  franchise_id, tier, name, price, duration_days,
  free_haircuts, standard_picks, premium_picks,
  haircut_allowance, standard_allowance, premium_allowance,
  bill_discount_amount, bill_discount_min_total, is_most_popular
)
--  Values coming out of a VALUES list are typed text, not unknown, so they
--  need an explicit cast to reach a numeric column.
select f.id, v.tier::membership_tier, v.name, v.price::numeric, 60,
       v.haircuts, v.std, v.prem,
       299.00, 199.00, 349.00,
       v.disc::numeric, v.disc_min::numeric, v.popular
  from franchise f
 cross join (values
    ('silver', 'Silver', '349.00', 1, 1, 0, '0',      '0',      false),
    ('gold',   'Gold',   '549.00', 2, 2, 0, '0',      '0',      true),
    ('royal',  'Royal',  '899.00', 2, 0, 2, '300.00', '749.00', false)
 ) as v(tier, name, price, haircuts, std, prem, disc, disc_min, popular)
 where f.deleted_at is null
on conflict do nothing;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
--  A STARTING POINT for the benefit pools, not the final answer.
--
--  Without at least one tagged service the memberships sell but redeem
--  nothing, so these seed from the tier allowances: anything a standard pick
--  fully covers goes in the standard pool, anything a premium pick covers goes
--  in the premium pool, and cuts at or under the haircut allowance count as
--  basic. That is why D-Tan lands in both pools, which is correct.
--
--  THE OWNER MUST REVIEW THIS on the Services page. Only they know that a
--  Rs 299 "U Cut" is a basic cut while a Rs 299 treatment is not.
-- ---------------------------------------------------------------------------
update service
   set in_standard_pool = (price <= 199),
       in_premium_pool  = (price <= 349),
       is_basic_haircut = (
            price <= 299
        and name ilike '%cut%'
        and name not ilike '%advance%'
        and is_price_variable = false
       )
 where deleted_at is null;
