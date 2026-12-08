import { and, count, desc, eq, gte, ilike, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import { db } from '../../db/client.js'
import {
  branch, customer, invoice, invoiceItem, membership, membershipPlan, staff,
  whatsappMessage,
} from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import { regularWindowStart, type CustomerCategory } from './segmentation.js'

/** Customers are FRANCHISE-level: the same phone is the same person everywhere. */
const scope = (ctx: Ctx) =>
  and(eq(customer.franchiseId, ctx.franchiseId), isNull(customer.deletedAt))

export async function findByPhone(ctx: Ctx, phone: string) {
  const rows = await db
    .select().from(customer)
    .where(and(scope(ctx), eq(customer.phone, phone)))
    .limit(1)
  return rows[0] ?? null
}

export async function findById(ctx: Ctx, id: string) {
  const rows = await db
    .select().from(customer)
    .where(and(scope(ctx), eq(customer.id, id)))
    .limit(1)
  return rows[0] ?? null
}

/** Total tips this customer has given, across every completed bill. */
export async function tipsGiven(ctx: Ctx, customerId: string) {
  const rows = await db
    .select({ total: tipsGivenSql })
    .from(customer)
    .where(and(scope(ctx), eq(customer.id, customerId)))
    .limit(1)
  return rows[0]?.total ?? '0.00'
}

/**
 * Has a live membership right now.
 *
 * A correlated EXISTS rather than the left join below, because the join is
 * there to fetch the tier for display and a filter built on it would silently
 * change to an inner join.
 *
 * THE OUTER COLUMN IS WRITTEN OUT IN FULL, deliberately.
 *
 * Interpolating `${customer.id}` renders it QUALIFIED as "customer"."id" only
 * while this fragment stays hoisted to module scope. Inlined into a select or
 * a filter it renders as a bare "id", which inside the subquery resolves
 * against `membership` - it has an `id` of its own - so the test becomes
 * `m.customer_id = m.id`, matches nothing, and reports zero members for
 * everyone without erroring. That is the trap documented at the top of
 * jobs/handlers.ts, and it silently zeroed the same figure in the reports
 * module. Spelling out the reference cannot be mis-resolved wherever it ends
 * up being used.
 */
const isMemberNow = sql`exists (
  select 1 from membership m
   where m.customer_id = "customer"."id"
     and m.status = 'active'
     and m.end_date >= current_date
)`

/**
 * What this customer has handed over in tips, across every completed bill.
 *
 * Not a stored counter, unlike totalVisits and totalSpent. Those are
 * denormalised because segmentation reads them on every request; this is read
 * on two screens, and a counter would be a third thing that a void has to
 * remember to reverse. Derived, it simply stops counting a voided bill.
 *
 * THE OUTER COLUMN IS WRITTEN OUT IN FULL, for the reason documented on
 * isMemberNow above - a bare `id` inside the subquery would resolve against
 * `invoice` and match nothing, silently reporting zero for everybody.
 */
const tipsGivenSql = sql<string>`coalesce((
  select sum(ii.tip_amount)
    from invoice_item ii
    join invoice i on i.id = ii.invoice_id
   where i.customer_id = "customer"."id"
     and i.status = 'completed'
), 0)::numeric(12,2)::text`

/**
 * Held a membership at some point, but not now. The renewal list.
 *
 * Parenthesised as a whole: this is two clauses joined by `and`, and it is
 * used both as a WHERE filter and inside `count(*) filter (...)`. Without the
 * wrapper an adjacent condition could bind to the `not` rather than to the
 * pair.
 */
const isPastMember = sql`(
  exists (select 1 from membership m where m.customer_id = "customer"."id")
  and not ${isMemberNow}
)`

export async function list(ctx: Ctx, filters: {
  page: number
  pageSize: number
  search?: string
  category?: CustomerCategory
  isActive?: boolean
  /** Membership standing, which is independent of category and isActive. */
  membership?: 'member' | 'past_member'
}) {
  const term = filters.search?.trim()

  const where = and(
    scope(ctx),
    term ? or(ilike(customer.name, `%${term}%`), ilike(customer.phone, `%${term}%`)) : undefined,
    filters.category ? eq(customer.category, filters.category) : undefined,
    filters.isActive === undefined ? undefined : eq(customer.isActive, filters.isActive),
    filters.membership === 'member' ? isMemberNow : undefined,
    filters.membership === 'past_member' ? isPastMember : undefined,
  )

  const [rows, totalRow] = await Promise.all([
    db
      .select({
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        gender: customer.gender,
        category: customer.category,
        isActive: customer.isActive,
        totalVisits: customer.totalVisits,
        totalSpent: customer.totalSpent,
        lastVisitAt: customer.lastVisitAt,
        marketingOptInAt: customer.marketingOptInAt,
        marketingOptOutAt: customer.marketingOptOutAt,
        membershipId: membership.id,
        // The TIER is what the segment column shows now - "Member" on its own
        // says nothing about what someone actually holds.
        membershipTier: membershipPlan.tier,
        membershipEndDate: membership.endDate,
        /** Held one before and let it lapse - the renewal conversation. */
        isPastMember: sql<boolean>`${isPastMember}`,
        tipsGiven: tipsGivenSql,
      })
      .from(customer)
      .leftJoin(
        membership,
        and(
          eq(membership.customerId, customer.id),
          eq(membership.status, 'active'),
          gte(membership.endDate, sql`current_date`),
        ),
      )
      .leftJoin(membershipPlan, eq(membershipPlan.id, membership.planId))
      .where(where)
      .orderBy(desc(customer.lastVisitAt), desc(customer.createdAt))
      .limit(filters.pageSize)
      .offset((filters.page - 1) * filters.pageSize),
    db.select({ n: count() }).from(customer).where(where),
  ])

  return { rows, total: Number(totalRow[0]?.n ?? 0) }
}

/** Visit history, derived from invoices - there is no customer_visit table. */
export async function visitHistory(ctx: Ctx, customerId: string, limit = 20) {
  const invoices = await db
    .select({
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      date: invoice.createdAt,
      amount: invoice.totalAmount,
      status: invoice.status,
      branchName: branch.name,
    })
    .from(invoice)
    .innerJoin(branch, eq(branch.id, invoice.branchId))
    .where(and(
      eq(invoice.customerId, customerId),
      eq(invoice.franchiseId, ctx.franchiseId),
      eq(invoice.status, 'completed'),
    ))
    .orderBy(desc(invoice.createdAt))
    .limit(limit)

  if (invoices.length === 0) return []

  const lines = await db
    .select({
      invoiceId: invoiceItem.invoiceId,
      name: invoiceItem.name,
      itemType: invoiceItem.itemType,
      staffName: staff.name,
    })
    .from(invoiceItem)
    .leftJoin(staff, eq(staff.id, invoiceItem.staffId))
    .where(inArray(invoiceItem.invoiceId, invoices.map((i) => i.invoiceId)))

  return invoices.map((inv) => {
    const own = lines.filter((l) => l.invoiceId === inv.invoiceId)
    return {
      ...inv,
      services: own.filter((l) => l.itemType !== 'product').map((l) => l.name),
      products: own.filter((l) => l.itemType === 'product').map((l) => l.name),
      staff: [...new Set(own.map((l) => l.staffName).filter(Boolean))],
    }
  })
}

export async function activeMembership(ctx: Ctx, customerId: string) {
  const rows = await db
    .select({
      id: membership.id,
      planName: membershipPlan.name,
      tier: membershipPlan.tier,
      status: membership.status,
      startDate: membership.startDate,
      endDate: membership.endDate,
      // What is actually left of it. A membership is now a set of benefits,
      // so "they are a member" on its own tells a receptionist nothing.
      haircutsRemaining: membership.haircutsRemaining,
      standardPicksRemaining: membership.standardPicksRemaining,
      premiumPicksRemaining: membership.premiumPicksRemaining,
      billDiscountUsed: membership.billDiscountUsed,
      /** The TIER's one-time bill benefit. Zero on tiers that never had one. */
      billDiscountAmount: membershipPlan.billDiscountAmount,
    })
    .from(membership)
    .innerJoin(membershipPlan, eq(membershipPlan.id, membership.planId))
    .innerJoin(customer, eq(customer.id, membership.customerId))
    .where(and(
      eq(membership.customerId, customerId),
      eq(customer.franchiseId, ctx.franchiseId),
      eq(membership.status, 'active'),
      gte(membership.endDate, sql`current_date`),
    ))
    .limit(1)

  return rows[0] ?? null
}

export async function create(ctx: Ctx, input: {
  name: string
  phone: string
  gender: 'male' | 'female'
}) {
  const [row] = await db
    .insert(customer)
    .values({
      ...input,
      franchiseId: ctx.franchiseId,
      /*
       * NO MARKETING CONSENT IS WRITTEN HERE. A new customer is 'unknown' -
       * not reachable by any campaign - until somebody at the counter asks
       * and records the answer with POST /customers/:id/marketing-consent
       * (the billing screen's "Ask about offers").
       *
       * This used to write an opt-in on creation, on the reasoning that a
       * customer hands over their number expecting bills and offers. Meta's
       * Business Messaging Policy says the opposite in terms: giving a number
       * at the counter is NOT opt-in. The Terms tell salons the same,
       * docs/api-contracts.md has always given 'unknown' as the default, and
       * the billing screen was built around asking. A consent record nobody
       * was asked for is worse than no record - it is evidence of something
       * that did not happen.
       *
       * Customers created before this change keep the record they were given
       * (sources 'counter' and 'import'); that was the salon's decision.
       */
    })
    .returning()
  return row!
}

export async function update(ctx: Ctx, id: string, patch: {
  name?: string
  phone?: string
  gender?: 'male' | 'female'
}) {
  const [row] = await db
    .update(customer)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(scope(ctx), eq(customer.id, id)))
    .returning()
  return row ?? null
}

/**
 * Everything this system holds about one person, for a data access request.
 *
 * Assembled here rather than by the caller joining several repos, because the
 * whole point is that nothing is quietly left out - a request answered with
 * "here is your profile" while their message history sits in another table is
 * not an answer. Every table that names a customer is queried, and the shape is
 * meant to be handed over as-is.
 *
 * Each query is scoped by `ctx.franchiseId` in its own right rather than
 * trusting the first lookup. Nothing here is reachable across a tenant even if
 * a caller supplies an id from another franchise, and this is a bulk read of
 * personal data, which is the last place to be relying on a check made earlier.
 *
 * Returns null when the customer is not in the caller's franchise, or has been
 * erased. There is nothing left to export from an erased row by design.
 */
export async function exportForSubject(ctx: Ctx, id: string) {
  const [profile] = await db
    .select().from(customer)
    .where(and(scope(ctx), eq(customer.id, id)))
    .limit(1)
  if (!profile) return null

  const bills = await db
    .select({
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      createdAt: invoice.createdAt,
      branch: branch.name,
      subtotal: invoice.subtotal,
      discountAmount: invoice.discountAmount,
      totalAmount: invoice.totalAmount,
      paymentMethod: invoice.paymentMethod,
      status: invoice.status,
    })
    .from(invoice)
    .innerJoin(branch, eq(branch.id, invoice.branchId))
    .where(and(
      eq(invoice.customerId, id),
      eq(invoice.franchiseId, ctx.franchiseId),
    ))
    .orderBy(desc(invoice.createdAt))

  const lines = bills.length === 0 ? [] : await db
    .select({
      invoiceId: invoiceItem.invoiceId,
      name: invoiceItem.name,
      itemType: invoiceItem.itemType,
      quantity: invoiceItem.quantity,
      unitPrice: invoiceItem.unitPrice,
      discountAmount: invoiceItem.discountAmount,
      benefitAmount: invoiceItem.benefitAmount,
      lineTotal: invoiceItem.lineTotal,
    })
    .from(invoiceItem)
    .where(inArray(invoiceItem.invoiceId, bills.map((b) => b.id)))

  const memberships = await db
    .select({
      id: membership.id,
      plan: membershipPlan.name,
      status: membership.status,
      startDate: membership.startDate,
      endDate: membership.endDate,
      purchasedAt: membership.createdAt,
    })
    .from(membership)
    .innerJoin(membershipPlan, eq(membershipPlan.id, membership.planId))
    // `membership` carries no franchise_id of its own; it is scoped through the
    // customer, exactly as activeMembership() does.
    .innerJoin(customer, eq(customer.id, membership.customerId))
    .where(and(
      eq(membership.customerId, id),
      eq(customer.franchiseId, ctx.franchiseId),
    ))
    .orderBy(desc(membership.createdAt))

  const messages = await db
    .select({
      queuedAt: whatsappMessage.createdAt,
      sentAt: whatsappMessage.sentAt,
      messageType: whatsappMessage.messageType,
      status: whatsappMessage.status,
      body: whatsappMessage.body,
    })
    .from(whatsappMessage)
    // whatsapp_message is branch-scoped, so the franchise filter goes through
    // branch rather than being assumed from the customer lookup above.
    .innerJoin(branch, eq(branch.id, whatsappMessage.branchId))
    .where(and(
      eq(whatsappMessage.customerId, id),
      eq(branch.franchiseId, ctx.franchiseId),
    ))
    .orderBy(desc(whatsappMessage.createdAt))

  /*
   * Grouped into the bills they belong to. A flat list of line items with an
   * invoice id in each row is a database export, not something a person can
   * read, and this is going to a person.
   */
  const linesByInvoice = new Map<string, typeof lines>()
  for (const line of lines) {
    const list = linesByInvoice.get(line.invoiceId) ?? []
    list.push(line)
    linesByInvoice.set(line.invoiceId, list)
  }

  return {
    generatedAt: new Date().toISOString(),
    profile: {
      name: profile.name,
      phone: profile.phone,
      gender: profile.gender,
      // The retired 'vip' member reads as 'regular' everywhere else; an access
      // request must not be the one place it leaks out (see CLAUDE.md).
      category: profile.category === 'vip' ? 'regular' : profile.category,
      isActive: profile.isActive,
      totalVisits: profile.totalVisits,
      totalSpent: profile.totalSpent,
      firstVisitAt: profile.firstVisitAt,
      lastVisitAt: profile.lastVisitAt,
      recordCreatedAt: profile.createdAt,
      marketingOptOutAt: profile.marketingOptOutAt,
    },
    invoices: bills.map((bill) => ({
      ...bill,
      items: (linesByInvoice.get(bill.id) ?? []).map(({ invoiceId: _invoiceId, ...line }) => line),
    })),
    memberships,
    whatsappMessages: messages,
  }
}

export type MarketingStatus = 'unknown' | 'opted_in' | 'opted_out'

/**
 * The single reading of two timestamps, so nothing has to re-derive it.
 *
 * An opt-out always wins, even over a later opt-in: the safe reading of
 * contradictory consent is the one that sends nothing.
 */
export function marketingStatus(row: {
  marketingOptOutAt: Date | null
  marketingOptInAt: Date | null
}): MarketingStatus {
  if (row.marketingOptOutAt) return 'opted_out'
  if (row.marketingOptInAt) return 'opted_in'
  return 'unknown'
}

/**
 * Records consent to marketing, or its withdrawal.
 *
 * Separate from `update()` so it cannot be changed by accident as part of an
 * ordinary profile edit, and so the audit entry says what it was.
 *
 * OPTING IN CLEARS A PRIOR OPT-OUT and vice versa, because the two timestamps
 * together are a state rather than a history - leaving both set would leave the
 * derived status permanently pinned to opted_out and make a later opt-in look
 * accepted while doing nothing.
 */
export async function setMarketingConsent(
  ctx: Ctx,
  id: string,
  status: 'opted_in' | 'opted_out',
  source: string,
  now = new Date(),
) {
  const patch = status === 'opted_in'
    ? { marketingOptInAt: now, marketingOptInSource: source, marketingOptOutAt: null }
    : { marketingOptOutAt: now, marketingOptInAt: null, marketingOptInSource: null }

  const [row] = await db
    .update(customer)
    .set({ ...patch, updatedAt: now })
    .where(and(scope(ctx), eq(customer.id, id)))
    .returning({
      id: customer.id,
      marketingOptInAt: customer.marketingOptInAt,
      marketingOptOutAt: customer.marketingOptOutAt,
    })
  return row ?? null
}

/**
 * An opt-out arriving from an inbound WhatsApp message.
 *
 * No Ctx: a webhook has no signed-in user. It is keyed on the phone number Meta
 * reports, scoped to the franchises that own the branch the message arrived at,
 * and can only ever REMOVE consent - so the worst a spoofed call could achieve
 * is to stop messages, which is the safe direction.
 */
export async function optOutByPhone(franchiseId: string, phone: string, now = new Date()) {
  const [row] = await db
    .update(customer)
    .set({
      marketingOptOutAt: now,
      marketingOptInAt: null,
      marketingOptInSource: null,
      updatedAt: now,
    })
    .where(and(
      eq(customer.franchiseId, franchiseId),
      eq(customer.phone, phone),
      isNull(customer.deletedAt),
    ))
    .returning({ id: customer.id })
  return row ?? null
}

/**
 * ERASURE. Severs a customer's identity and leaves the money alone.
 *
 * The row is not deleted, because `invoice.customer_id` references it and the
 * bills have to survive: books of account are retained under obligations that
 * have nothing to do with data protection, and deleting the customer would
 * either orphan the bill or silently rewrite last year's revenue. What goes is
 * the person: name and phone are overwritten, `anonymised_at` records that it
 * happened, and `deleted_at` takes the row out of every operational list,
 * since `scope()` filters on it.
 *
 * THE COPIES GO TOO. Every WhatsApp message keeps the number it was sent to and
 * what it said, and those rows were left behind: `GET /whatsapp/messages`
 * still showed the real number beside "Erased customer". The same transaction
 * now overwrites each message's number with the same placeholder and drops its
 * text. Delivery status, template and Meta's message id stay - they say that a
 * message was sent, not to whom.
 *
 * The replacement phone deliberately is NOT a valid number. A 10-digit
 * placeholder would be indistinguishable from a real one and could collide
 * with a real person's in another franchise, so the constraint added in
 * migration 0017 admits an `ANON-<uuid>` form instead. The uuid is the row's
 * own id, which is random and says nothing about who it was; it is there only
 * so the (franchise_id, phone) unique index still holds across many erasures.
 *
 * `gender` is NOT NULL and its enum has only 'male' and 'female', so it cannot
 * be blanked. It is left as it stands: one bit, on a row whose every
 * identifying field is gone and which no longer appears in any list. Widening
 * the enum to carry an 'undisclosed' member is a schema change worth making if
 * that bit is judged to matter.
 *
 * ONE WAY. Nothing in the live database keeps the original values afterwards
 * and no code path restores them. Only a backup taken earlier still has them.
 *
 * Returns null if the id does not belong to this franchise, or has already
 * been erased - the caller cannot tell those apart, which is correct: neither
 * should confirm that a customer exists in someone else's franchise.
 */
export async function anonymise(ctx: Ctx, id: string, now = new Date()) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(customer)
      .set({
        name: 'Erased customer',
        phone: sql`'ANON-' || ${customer.id}`,
        anonymisedAt: now,
        deletedAt: now,
        updatedAt: now,
        /*
         * The behavioural PROFILE goes with the identity. Every report that reads
         * these filters on `deleted_at`, so zeroing them costs no figure
         * anywhere, and the same totals survive on the invoices themselves where
         * they belong.
         */
        totalVisits: 0,
        totalSpent: '0',
        isActive: false,
        category: 'new',
        /*
         * BUT `first_visit_at` AND `last_visit_at` STAY, and this is deliberate.
         *
         * `newVsReturning` and the per-branch customer split in reports.repo.ts
         * join `customer` to `invoice` WITHOUT a `deleted_at` filter - correctly,
         * because an erased customer's bills are still real revenue and dropping
         * them would rewrite history. Both then bucket on `first_visit_at`.
         *
         * Nulling it made those rows match neither `>= start` nor `< start`, so
         * an erased customer's revenue counted as neither new nor returning and
         * the two halves silently stopped summing to the period's total. No error,
         * no warning, just a report that no longer adds up.
         *
         * A bare date on a row carrying no name, no phone and no counters is not
         * identifying, and keeping it is what holds the books together.
         * `anonymised_at` already excludes the row from ever being erased twice,
         * so nothing depends on these being null.
         */
      })
      .where(and(scope(ctx), eq(customer.id, id)))
      .returning({ id: customer.id, anonymisedAt: customer.anonymisedAt })
    if (!row) return null

    /*
     * Only once the customer update above has proved this id belongs to the
     * caller's franchise - a message row carries a branch, not a franchise, so
     * this must never run on an id the scoped update did not match.
     */
    await tx
      .update(whatsappMessage)
      .set({ phone: sql`'ANON-' || ${whatsappMessage.customerId}`, body: null, updatedAt: now })
      .where(eq(whatsappMessage.customerId, row.id))

    return row
  })
}

/**
 * Who is due for erasure under a retention period, WITHOUT erasing anything.
 *
 * `months` comes from configuration and has no default anywhere in this
 * codebase - see `RETENTION_CUSTOMER_INACTIVE_MONTHS` in config/env.ts for why
 * shipping a guess would be wrong.
 *
 * A customer who has never been billed is measured from when the record was
 * created, otherwise a row entered by mistake would sit forever with a null
 * `last_visit_at` and never come due.
 *
 * `limit` is a safety valve: a wrong period cannot take out the whole customer
 * base in one run.
 */
export async function dueForErasure(
  ctx: Ctx,
  months: number,
  limit: number,
  now = new Date(),
) {
  const cutoff = new Date(now)
  cutoff.setMonth(cutoff.getMonth() - months)

  return db
    .select({
      id: customer.id,
      lastVisitAt: customer.lastVisitAt,
      createdAt: customer.createdAt,
    })
    .from(customer)
    .where(and(
      scope(ctx),
      isNull(customer.anonymisedAt),
      /*
       * Never billed falls back to when the record was created.
       *
       * THE CAST IS LOAD-BEARING. A JS Date bound against a `coalesce(...)`
       * has no column for Drizzle to infer a type from, so the driver is
       * handed a Date it cannot encode and the query dies with
       * ERR_INVALID_ARG_TYPE. Passing an ISO string with an explicit
       * ::timestamptz gives it the type the expression could not supply.
       */
      sql`coalesce(${customer.lastVisitAt}, ${customer.createdAt}) < ${cutoff.toISOString()}::timestamptz`,
    ))
    // Oldest first, so a capped run always clears the longest-overdue.
    .orderBy(sql`coalesce(${customer.lastVisitAt}, ${customer.createdAt}) asc`)
    .limit(limit)
}

/** Written by resegment() and the nightly re-categorisation job. */
export async function updateSegment(ctx: Ctx, id: string, seg: {
  category: CustomerCategory
  isActive: boolean
}) {
  const [row] = await db
    .update(customer)
    .set({ ...seg, updatedAt: new Date() })
    .where(and(scope(ctx), eq(customer.id, id)))
    .returning()
  return row ?? null
}

/** Counts visits inside the "regular" window, for segmentation. */
export async function recentVisitCount(ctx: Ctx, customerId: string, now = new Date()) {
  const rows = await db
    .select({ n: count() })
    .from(invoice)
    .where(and(
      eq(invoice.customerId, customerId),
      eq(invoice.franchiseId, ctx.franchiseId),
      eq(invoice.status, 'completed'),
      gte(invoice.createdAt, regularWindowStart(now)),
    ))
  return Number(rows[0]?.n ?? 0)
}

/** Customers acquired inside a window - distinct from the `new` CATEGORY. */
export async function countCreatedBetween(ctx: Ctx, from: Date, to: Date) {
  const rows = await db
    .select({ n: count() })
    .from(customer)
    .where(and(
      scope(ctx),
      gte(customer.createdAt, from),
      lt(customer.createdAt, to),
    ))
  return Number(rows[0]?.n ?? 0)
}

export async function stats(ctx: Ctx) {
  const rows = await db
    .select({ category: customer.category, isActive: customer.isActive, n: count() })
    .from(customer)
    .where(scope(ctx))
    .groupBy(customer.category, customer.isActive)

  const out = { total: 0, new: 0, regular: 0, inactive: 0 }
  for (const r of rows) {
    const n = Number(r.n)
    out.total += n
    /**
     * 'vip' is retired. The enum member still exists in the database, so a row
     * written before it was withdrawn can still come back here - it counts as
     * a regular, which is what it always meant, rather than silently
     * disappearing from a bucket and making the totals stop adding up. The
     * nightly re-categorisation rewrites those rows properly.
     */
    if (r.category === 'new') out.new += n
    else out.regular += n
    if (!r.isActive) out.inactive += n
  }

  // Membership standing, counted separately - it is a different question from
  // the value tier and the two must not be conflated on screen.
  const memberRows = await db
    .select({
      members: sql<number>`count(*) filter (where ${isMemberNow})::int`,
      pastMembers: sql<number>`count(*) filter (where ${isPastMember})::int`,
    })
    .from(customer)
    .where(scope(ctx))

  return {
    ...out,
    members: Number(memberRows[0]?.members ?? 0),
    pastMembers: Number(memberRows[0]?.pastMembers ?? 0),
  }
}
