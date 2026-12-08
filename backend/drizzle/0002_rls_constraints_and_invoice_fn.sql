-- ============================================================================
--  Hand-written migration. Run this AFTER drizzle-kit has created the tables.
--  Rename it to follow whatever number drizzle-kit generated last.
-- ============================================================================


-- ----------------------------------------------------------------------------
--  1. RLS deny-all
-- ----------------------------------------------------------------------------
--  This does NOT protect against bugs in your Express code. Express connects
--  with a role that has BYPASSRLS, so these policies never fire for it -
--  tenant scoping is enforced in the repository layer instead, and proven by
--  the two-branch isolation test.
--
--  What this DOES protect: your anon key ships inside the frontend JavaScript
--  bundle and is public by design. Anyone can extract it. ENABLE without any
--  permissive policy means Postgres denies every row to the anon and
--  authenticated roles, so that key unlocks nothing even if the Data API is
--  ever switched back on.
--
--  Deliberately NOT using FORCE ROW LEVEL SECURITY - that would apply RLS to
--  the table owner too, and break your own backend.

do $$
declare t text;
begin
  foreach t in array array[
    'franchise', 'branch', 'app_user', 'staff',
    'customer',
    'service', 'service_combo', 'service_combo_item', 'discount_rule',
    'invoice', 'invoice_item', 'staff_performance',
    'product', 'inventory_item', 'inventory_transaction',
    'membership_plan', 'membership',
    'review', 'whatsapp_message', 'notification'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;


-- ----------------------------------------------------------------------------
--  2. Branch-aware invoice numbering
-- ----------------------------------------------------------------------------
--  Two receptionists billing at the same second must never get the same
--  number. UPDATE ... RETURNING takes a row lock on that branch, so concurrent
--  calls serialise per branch (and only per branch - other branches are
--  unaffected). Call this INSIDE the same transaction that inserts the invoice.
--
--  Produces e.g. MUM01-000123.

create or replace function next_invoice_number(p_branch_id uuid)
returns text
language plpgsql
as $$
declare
  v_code text;
  v_seq  integer;
begin
  update branch
     set invoice_counter = invoice_counter + 1
   where id = p_branch_id
  returning code, invoice_counter into v_code, v_seq;

  if v_code is null then
    raise exception 'branch % not found', p_branch_id;
  end if;

  return v_code || '-' || to_char(v_seq, 'FM000000');
end;
$$;

--  NOTE for later: if your client's CA wants invoice numbers to restart each
--  financial year (common for GST filing), add an fy column to branch and
--  include it in the format. Decide before you issue real invoices - changing
--  the scheme afterwards is painful.


-- ----------------------------------------------------------------------------
--  3. Data integrity constraints
-- ----------------------------------------------------------------------------

--  Phone numbers are normalised on write. This is the backstop that catches
--  anything the application layer misses, so you never end up with three
--  customer rows for one person.
alter table customer
  add constraint customer_phone_format
  check (phone ~ '^[6-9][0-9]{9}$');

--  An invoice_item points at exactly one catalogue row, matching its type.
alter table invoice_item
  add constraint invoice_item_one_ref
  check (
    (item_type = 'service' and service_id is not null and product_id is null and combo_id is null)
 or (item_type = 'product' and product_id is not null and service_id is null and combo_id is null)
 or (item_type = 'combo'   and combo_id   is not null and service_id is null and product_id is null)
  );

--  Products earn no commission - only services do.
alter table invoice_item
  add constraint invoice_item_product_no_commission
  check (item_type <> 'product' or commission_amount = 0);

--  A voided invoice must record who, when, and why.
alter table invoice
  add constraint invoice_void_fields
  check (
    status <> 'voided'
    or (voided_by is not null and voided_at is not null and void_reason is not null)
  );

alter table review
  add constraint review_rating_range check (rating between 1 and 5);

alter table staff_performance
  add constraint staff_perf_month_range check (month between 1 and 12);
