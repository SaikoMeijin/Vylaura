# salon-backend - conventions

Multi-tenant SaaS for a salon franchise. One database serves every franchise
and branch. Read `docs/api-contracts.md` before touching a route.

## The rule that matters most

**Tenant isolation is enforced in the repository layer, not by the database.**

Supabase's `service_role` has `BYPASSRLS`, so RLS policies never fire for this
backend. RLS is enabled deny-all on all 27 tables, but that only defends the
public `anon` key - it does nothing about a bug in this codebase.

So:

1. Every data-access function takes `ctx` as its **first argument**:
   ```ts
   type Ctx = {
     franchiseId: string
     branchId: string | null   // null for super_owner
     role: 'super_owner' | 'owner' | 'receptionist' | 'staff'
     userId: string
   }
   ```
2. Every query filters on `ctx.franchiseId`, and on `ctx.branchId` unless the
   role is `super_owner`.
3. **All database access lives in `*.repo.ts` files.** Route handlers and
   services never import `db`. An ESLint rule enforces this.
4. Every query on a soft-deletable table filters `isNull(table.deletedAt)`.

If you are writing `db.select()` outside a `*.repo.ts` file, stop - you are
about to leak one branch's data into another's.

## Layout

```
src/
  db/
    schema/        Drizzle table definitions (27 tables)
    client.ts      db instance - import ONLY from *.repo.ts
  modules/
    <domain>/
      *.repo.ts      all SQL for this domain, ctx-scoped
      *.service.ts   business logic, calls repos
      *.routes.ts    Express router, validates with Zod
      *.schema.ts    Zod request/response schemas
  middleware/      auth, tenant context, RBAC, error handler
docs/api-contracts.md   the contract both repos build against
drizzle/                migrations - never edit an applied one
```

## Money

Always `numeric` in the DB and **strings** in TypeScript and JSON: `"425.00"`.
Never a JS number - floats lose paise. Use a decimal library for arithmetic.

## Locked business rules

- **Commission** is 5% of the line **after discount but before the membership
  allowance**, frozen at billing time. A discount is money the salon gave away
  so commission follows it down; an allowance is money the customer already
  paid for, and the stylist did the work either way. Always 0 for products.
  Combo prices are allocated across their services proportionally to individual
  list price, then commission taken per share.
- **Only ONE rule discount may apply to a bill.** Off-peak and seasonal can be
  live at the same instant; the receptionist picks one. Enforced by
  `assertSingleDiscount()` in billing.service.ts, which refuses rather than
  silently stacking or silently choosing.
- **Customer segments** are two independent fields: `category` (`new|regular`)
  and `isActive`. A lapsed regular stays a regular. **There is no VIP** - value
  is expressed by the membership TIER. The `vip` enum member survives only
  because dropping a Postgres enum value means recreating the type; nothing
  assigns it, and the repo layer maps a legacy row to `regular` on the way out.
- **Leaderboard and Staff show performance, Reports shows revenue.** Work
  covered by a membership allowance counts at the service's full price on
  `/staff` and `/staff/leaderboard`, and net on `/reports/*`. That difference
  is deliberate; keep the two apart.
- **Anonymous walk-ins** are allowed - `invoice.customerId` is nullable.
- **Memberships are ALLOWANCES by default, with a percentage as an opt-in
  alternative.** `membershipPlan.discountPercent` is `'0.00'` on every tier the
  product ships with, and zero means the allowance model behaves exactly as it
  always has. Above zero it REPLACES the model: allowances still apply first,
  then the percentage takes its cut of what is left, the one-time bill discount
  is ignored, and rule discounts do not stack on top. It exists because some
  salons sell a flat discount card and refusing them is a worse answer than
  supporting both - but a percentage is most generous on the most expensive work
  and has no ceiling, which is why allowances remain the default.
- **No loyalty points.** Deliberately cut; do not add a column back.
- **A branch is ARCHIVED, never deleted**, and archiving takes its people down
  with it. Restore reactivates only the rows carrying `archivedWithBranchAt`, so
  somebody revoked deliberately before the archive stays revoked.
- **Vylaura's own staff live in `platform_admin`, never in `app_user`.** That
  table has no franchise, and the platform router at `/api/v1/platform` never
  builds a tenant context. **It must stay mounted BEFORE `/api/v1`** - Express
  matches mounts in order and `/api/v1` is a prefix, so mounted second the whole
  platform area is unreachable behind the tenant `authenticate`. A test asserts
  the routing, not the source text: both mounts looked correct when this was
  broken. It provisions and it counts; it does not read a salon's data, and a
  test asserts the route file never mentions customers, invoices or revenue. It
  MAY write a salon's configuration during onboarding - a menu imported from the
  price list they supplied - which is provisioning, not reading. `commitMenuDraft`
  therefore takes an explicit `franchiseId` rather than a `ctx`: the alternatives
  were a duplicated transaction that would drift, or a fabricated tenant context,
  which is the exact shape of the bug the ctx rule exists to prevent.
- **`app_user.email` is the credential, and it is editable.** With no password,
  the address IS the login, so `PATCH /users/:id` with a new `email` moves access
  from one Google account to another. Two things must happen together and both
  fail silently if forgotten: `supabaseUid` is cleared (it is verified on every
  sign-in and fails CLOSED, so leaving it makes a row nobody can use and only
  direct database access can repair), and uniqueness is checked with
  `findByEmailAnywhere` rather than the franchise-scoped `findByEmail`, because
  `app_user_email_uq` is global. Naming the holder is fine inside your own
  franchise and a cross-tenant leak outside it.
- **A bill may be tendered more than one way.** `invoice.paymentSplit` holds
  the exact cash/UPI/card amounts and is null on the overwhelming majority of
  bills. `paymentMethod` is ALWAYS set - on a split bill it carries the largest
  component - because every filter, export and dashboard groups on that one
  column and a split must never make a bill disappear from them. The parts must
  sum to the total to the paisa; `resolveTender()` refuses rather than storing a
  till that will not reconcile. Only `/reports/revenue`'s method breakdown and
  the PDF read the split itself.
- **A MISSED bill may be entered with the date and time it happened.** It is
  written to `createdAt`, because that is what every report, filter and rollup
  orders by; `enteredAt` records when it was actually keyed in. Owner and
  Receptionist only, and past dates only - there is deliberately NO limit on
  how far back, by the client's decision. It is priced against
  the discount rules that were live THEN, and it sends no WhatsApp - the bill
  message thanks somebody for a visit and a week later that reads as a mistake.
  **It is the one thing that reopens a frozen `staff_performance` month**: the
  work was done and commission is tracked month by month, so the rollup for
  that month is recomputed. A backdated VOID still never moves it - that
  asymmetry is deliberate and is the point of the rule.
- **A TIP IS NOT PART OF THE BILL.** `invoice_item.tipAmount` sits beside a
  line and is excluded from `subtotal`, from every discount, from
  `benefitAmount`, from `lineTotal`, from `invoice.totalAmount`, from
  `customer.totalSpent` and - the expensive one - from the COMMISSION BASE. It
  is the customer's money going to the stylist, so a salon paying 5% of it
  would be paying commission on money it never received. It is on the LINE
  rather than the invoice so it can be credited to whoever did the work, which
  is why products (no staff) never carry one. A combo tip is allocated across
  the expanded member lines on the same weights as the combo price. The quote
  reports `tipTotal` and `amountCollected` (= total + tips) so the counter has
  ONE figure to ask for; the PDF prints the tip below the total, never inside
  it. Staff tips are frozen into `staff_performance.tipsEarned` with the rest
  of the monthly rollup but are NEVER part of the ranking - a board ranked on
  tips rewards whoever served the most generous customers. A customer's
  `tipsGiven` is DERIVED from completed invoices rather than stored, so a void
  reverses it for free instead of being one more counter to unwind.
- **A SERVICE MAY CARRY ITS OWN STANDING DISCOUNT.** `service.discountPercent`
  is `'0.00'` on every service until an owner sets one. It applies whenever the
  service is billed - always, because it is a price the owner set rather than
  something the receptionist chooses. A rule discount MAY then be applied on
  top, and it bites what is **LEFT after the offer**, not the gross:
  sequential, so 5% + 15% is 19.25% off and can never reach 100% by accident.
  (An earlier revision blocked rule discounts on a discounted line; the client
  reversed it, because the Apply button then computed zero and was
  indistinguishable from a broken control. Whether the rule is given at all is
  still entirely the owner's call, and the billing screen starts every bill
  with all rules switched off, so nothing stacks by itself.) Both come AFTER
  the membership allowance, on what is left. Commission follows both down. A
  service offer never applies inside a COMBO - a bundle already carries its own
  discount. It reaches the bill as ONE aggregated `type: 'service'` entry,
  non-removable, carrying the real `percentOff` when every offer on the bill
  shares one rate and `'0.00'` when they differ. **Nothing renders a
  `(0.00%)` label** - the PDF and both screens omit the parenthetical, because
  an offer labelled 0.00% beside a real deduction contradicts itself.
- **Attendance is one row per person per day**, upserted on
  `(staff_id, work_date)` - a second mark is an EDIT, never a second row.
  `workDate` is the salon-local day and is stored rather than derived, because
  an absent person has no instant to derive it from. **`status: null` is NOT
  absent**: it means nobody has filled the sheet in yet, and the two must never
  render the same way or an unmarked day reads as a salon nobody came to.
  Absent and leave carry no times. Owner and Receptionist may mark; Staff may
  not, because nobody signs in their own attendance.
- **Footfall counts BILLS, not distinct customers.** Somebody who comes twice
  in a day is two visits, and it is the only measure that can include an
  anonymous walk-in at all. The window is TRAILING (7 or 30 days), not
  calendar, and quiet days are filled in at zero - a graph that omits them
  draws a busy line through a week the salon was empty.
- **An Owner may change somebody's role**, bounded by the same `MAY_CREATE`
  table that governs invites - one question, one answer, no second copy to
  drift. An Owner may set receptionist or staff and is refused Owner; nobody
  may set Super Owner through the API. `assertNotSelf` and `assertMayManage`
  are the other two gates and all three still apply.
- **The menu searches by PRICE as well as by name.** A whole number matches
  anything that ROUNDS to it, so `169` finds `168.60` and `169.49` - nobody at
  a counter types the paise. Typing the paise still works and then means
  exactly that price. ORed with the name match, never substituted for it.
- **`gstRate`** is stored on services and products but never displayed in v1.
- **Invoices are voided, never deleted.** Voiding reverses stock, customer
  counters, and staff performance.
- **`staff` is separate from `app_user`.** Barbers exist without logins.
  Anything about who performed a service reads `staff`, never `app_user`.

## Auth

Verify the Supabase JWT against the JWKS URL (asymmetric - there is no shared
secret), then look up the email in `app_user`. **No row means 403**, even for a
valid Google login. That lookup is the entire invite-only mechanism.

The one exception to what that 403 *says*: when the salon account is refused
and the email has an active `platform_admin` row, the code is `PLATFORM_ONLY`
rather than `NOT_INVITED`, so the frontend routes Vylaura's own staff to
`/platform` instead of to a screen telling them to ask a salon owner for an
invite that must never exist.

`refusalFor()` decides refusal for ALL THREE reasons in one place - no row, a
deactivated row, a suspended franchise - and the platform lookup sits inside the
single branch that handles them. Both halves matter. Split back into separate
`if` blocks, an administrator who once had a salon account and gave it up leaves
a deactivated row and takes the branch that never asks; hoisted above the
refusal, anyone who is both an administrator and a salon owner loses access to
their own salon.

## Migrations

```
npm run db:generate    # after changing schema files
npm run db:migrate     # apply
```

Never create a table in the Supabase dashboard - it would exist in dev and
silently not in production. Drizzle tracks applied migrations by **timestamp**,
so editing an already-applied migration file does nothing; add a new one.

For SQL Drizzle can't express (functions, RLS, CHECK constraints):
`npx drizzle-kit generate --custom --name=whatever`

## Testing

Two tests are non-negotiable and must stay green:

1. **Tenant isolation** - seed two branches, assert every list endpoint called
   with branch A's ctx returns zero branch B rows. This test *is* the security
   guarantee.
2. **Billing maths** - discount stacking, combo allocation, commission base.
   These are the calculations where wrong code looks completely plausible and
   costs the client real money.
