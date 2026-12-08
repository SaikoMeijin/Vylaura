import {
  and, asc, count, countDistinct, desc, eq, gt, gte, isNotNull, isNull, lt, sql,
  sum,
} from 'drizzle-orm'
import { db } from '../../db/client.js'
import {
  branch, customer, inventoryItem, invoice, invoiceItem, membership,
  membershipPlan, membershipRedemption, product, review, service,
  serviceCategory, staff,
} from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'

/**
 * Monthly reports. Every query is bounded by franchise, and by branch unless a
 * Super Owner is looking across the chain.
 *
 * Period boundaries arrive as Date objects already computed in Asia/Kolkata by
 * the service layer - see lib/period.ts for why that matters.
 *
 * Voided invoices are excluded everywhere. A report that counts cancelled
 * bills is worse than no report, because it looks authoritative.
 */

/**
 * Membership standing, as correlated EXISTS clauses.
 *
 * THE OUTER COLUMN IS WRITTEN OUT IN FULL, deliberately.
 *
 * Interpolating `${customer.id}` into a template like this renders it
 * UNQUALIFIED as "id". Inside the subquery that resolves against `membership`,
 * which has an `id` of its own - so the test becomes
 * `m.customer_id = m.id`, matches nothing, and returns zero for every customer
 * without erroring. It is the same trap documented at the top of
 * jobs/handlers.ts, and it silently reported "0 members" here until it was
 * caught. Spelling out "customer"."id" cannot be mis-resolved.
 */
const IS_MEMBER_NOW = sql`exists (
  select 1 from membership m
   where m.customer_id = "customer"."id"
     and m.status = 'active'
     and m.end_date >= current_date
)`

/** Held one at some point, but not now. The renewal list. */
const IS_PAST_MEMBER = sql`(
  exists (select 1 from membership m where m.customer_id = "customer"."id")
  and not ${IS_MEMBER_NOW}
)`

const inPeriod = (branchId: string | null, from: Date, to: Date, ctx: Ctx) => and(
  eq(invoice.franchiseId, ctx.franchiseId),
  branchId ? eq(invoice.branchId, branchId) : undefined,
  eq(invoice.status, 'completed'),
  gte(invoice.createdAt, from),
  lt(invoice.createdAt, to),
)

// ------------------------------------------------------------------ revenue

/**
 * What one payment method actually took, split bills included.
 *
 * A bill paid half in notes and half by UPI carries the LARGER half in
 * `payment_method`, so grouping on that column alone would credit the whole
 * amount to one method and leave the till short by the other. Where
 * `payment_split` is set it is the authority and the three parts sum to the
 * bill; where it is null the whole total belongs to `payment_method`.
 *
 * These three columns still add up to `revenue` either way, which is the only
 * property that makes the figure worth printing.
 */
const tendered = (method: 'cash' | 'upi' | 'card') => sql<string>`coalesce(sum(
  case
    when ${invoice.paymentSplit} is not null
      then coalesce((${invoice.paymentSplit} ->> ${method})::numeric, 0)
    when ${invoice.paymentMethod} = ${method} then ${invoice.totalAmount}
    else 0
  end
), 0)::text`


export async function revenueSummary(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  const rows = await db
    .select({
      revenue: sum(invoice.totalAmount),
      discounts: sum(invoice.discountAmount),
      subtotal: sum(invoice.subtotal),
      bills: countDistinct(invoice.id),
      cash: tendered('cash'),
      upi: tendered('upi'),
      // Without this column card takings would be collected in `revenue` but
      // absent from the payment split, and the till would never reconcile.
      card: tendered('card'),
    })
    .from(invoice)
    .where(inPeriod(branchId, from, to, ctx))

  const r = rows[0]
  return {
    revenue: r?.revenue ?? '0.00',
    discounts: r?.discounts ?? '0.00',
    subtotal: r?.subtotal ?? '0.00',
    bills: Number(r?.bills ?? 0),
    cash: r?.cash ?? '0.00',
    upi: r?.upi ?? '0.00',
    card: r?.card ?? '0.00',
  }
}

/**
 * Where the month's money came from, and what the memberships absorbed.
 *
 * A MEMBERSHIP FEE IS ITS OWN LINE, not part of service revenue. Folding it in
 * flattered the service figure with money that bought no service, and hid the
 * one number that says whether the membership programme is selling.
 *
 * `benefitsGiven` is the mirror of `discounts`: service value handed over under
 * an allowance the customer had already paid for. It is not a discount and is
 * not subtracted anywhere - it is here so an owner can weigh the fee income
 * above against what it costs to honour.
 */
export async function revenueByType(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  const rows = await db
    .select({
      services: sql<string>`coalesce(sum(case when ${invoiceItem.itemType} not in ('product', 'membership') then ${invoiceItem.lineTotal} else 0 end), 0)::text`,
      products: sql<string>`coalesce(sum(case when ${invoiceItem.itemType} = 'product' then ${invoiceItem.lineTotal} else 0 end), 0)::text`,
      memberships: sql<string>`coalesce(sum(case when ${invoiceItem.itemType} = 'membership' then ${invoiceItem.lineTotal} else 0 end), 0)::text`,
      benefitsGiven: sql<string>`coalesce(sum(${invoiceItem.benefitAmount}), 0)::text`,
      billsWithBenefit: sql<number>`count(distinct case when ${invoiceItem.benefitAmount} > 0 then ${invoiceItem.invoiceId} end)::int`,
    })
    .from(invoiceItem)
    .innerJoin(invoice, eq(invoice.id, invoiceItem.invoiceId))
    .where(inPeriod(branchId, from, to, ctx))

  const r = rows[0]
  return {
    services: r?.services ?? '0.00',
    products: r?.products ?? '0.00',
    memberships: r?.memberships ?? '0.00',
    benefitsGiven: r?.benefitsGiven ?? '0.00',
    billsWithBenefit: Number(r?.billsWithBenefit ?? 0),
  }
}

/**
 * Takings by day of the week, in salon time.
 *
 * This is the report that pays for itself: it names the quiet day, which is
 * exactly where an off-peak discount rule belongs. Averaged per occurrence, so
 * a month with five Saturdays does not make Saturday look better than it is.
 *
 * 0 = Sunday, matching both Postgres `extract(dow)` and discount_rule.daysOfWeek.
 */
export async function weekdayPattern(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  const local = sql`(${invoice.createdAt} at time zone 'Asia/Kolkata')`

  const rows = await db
    .select({
      day: sql<number>`extract(dow from ${local})::int`,
      revenue: sql<string>`coalesce(sum(${invoice.totalAmount}), 0)::text`,
      bills: sql<number>`count(distinct ${invoice.id})::int`,
      /** Distinct dates, so five Saturdays are not compared with four Mondays. */
      occurrences: sql<number>`count(distinct ${local}::date)::int`,
    })
    .from(invoice)
    .where(inPeriod(branchId, from, to, ctx))
    .groupBy(sql`extract(dow from ${local})`)
    .orderBy(asc(sql`extract(dow from ${local})`))

  return rows.map((r) => ({
    day: Number(r.day),
    revenue: r.revenue,
    bills: Number(r.bills),
    occurrences: Number(r.occurrences),
  }))
}

/**
 * First-timers against people coming back, by revenue.
 *
 * `customer.firstVisitAt` is set by the billing transaction, so a customer
 * whose first visit falls inside this period is new to the salon - not merely
 * new to this month. Anonymous walk-ins have no customer row and are excluded
 * from both sides rather than silently counted as new.
 */
export async function newVsReturning(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  /**
   * Bound as an ISO string with an explicit cast, not as a Date.
   *
   * Inside a `case when` the driver has no column to infer a parameter type
   * from, so a raw Date is handed to the wire encoder as an object and the
   * query dies with "the string argument must be of type string". The cast
   * tells Postgres exactly what it is receiving.
   */
  const start = sql`${from.toISOString()}::timestamptz`

  const rows = await db
    .select({
      newRevenue: sql<string>`coalesce(sum(case when ${customer.firstVisitAt} >= ${start} then ${invoice.totalAmount} else 0 end), 0)::text`,
      returningRevenue: sql<string>`coalesce(sum(case when ${customer.firstVisitAt} < ${start} then ${invoice.totalAmount} else 0 end), 0)::text`,
      newCustomers: sql<number>`count(distinct case when ${customer.firstVisitAt} >= ${start} then ${customer.id} end)::int`,
      returningCustomers: sql<number>`count(distinct case when ${customer.firstVisitAt} < ${start} then ${customer.id} end)::int`,
    })
    .from(invoice)
    .innerJoin(customer, eq(customer.id, invoice.customerId))
    .where(inPeriod(branchId, from, to, ctx))

  const r = rows[0]
  return {
    newRevenue: r?.newRevenue ?? '0.00',
    returningRevenue: r?.returningRevenue ?? '0.00',
    newCustomers: Number(r?.newCustomers ?? 0),
    returningCustomers: Number(r?.returningCustomers ?? 0),
  }
}

export async function dailyRevenue(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  const rows = await db
    .select({
      date: sql<string>`(${invoice.createdAt} at time zone 'Asia/Kolkata')::date::text`,
      revenue: sum(invoice.totalAmount),
      bills: countDistinct(invoice.id),
    })
    .from(invoice)
    .where(inPeriod(branchId, from, to, ctx))
    .groupBy(sql`(${invoice.createdAt} at time zone 'Asia/Kolkata')::date`)
    .orderBy(asc(sql`(${invoice.createdAt} at time zone 'Asia/Kolkata')::date`))

  return rows.map((r) => ({
    date: r.date, revenue: r.revenue ?? '0.00', bills: Number(r.bills),
  }))
}

// ----------------------------------------------------------------- services

/**
 * Every service with its sales, INCLUDING those that sold nothing.
 *
 * The zero rows are the point - "which of my services is nobody buying" is the
 * question that changes a menu. They survive because the invoice join is a
 * LEFT JOIN rather than a WHERE.
 */
export async function servicePerformance(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  return db
    .select({
      serviceId: service.id,
      name: service.name,
      categoryName: serviceCategory.name,
      gender: service.gender,
      price: service.price,
      unitsSold: sql<number>`coalesce(sum(case when ${invoice.id} is not null then ${invoiceItem.quantity} else 0 end), 0)::int`,
      revenue: sql<string>`coalesce(sum(case when ${invoice.id} is not null then ${invoiceItem.lineTotal} else 0 end), 0)::text`,
      /**
       * What memberships absorbed on this service. A popular service earning
       * little cash is a different problem from an unpopular one, and only
       * this column tells them apart.
       */
      benefitCovered: sql<string>`coalesce(sum(case when ${invoice.id} is not null then ${invoiceItem.benefitAmount} else 0 end), 0)::text`,
    })
    .from(service)
    .innerJoin(serviceCategory, eq(serviceCategory.id, service.categoryId))
    .leftJoin(invoiceItem, eq(invoiceItem.serviceId, service.id))
    .leftJoin(invoice, and(
      eq(invoice.id, invoiceItem.invoiceId),
      branchId ? eq(invoice.branchId, branchId) : undefined,
      eq(invoice.status, 'completed'),
      gte(invoice.createdAt, from),
      lt(invoice.createdAt, to),
    ))
    .where(and(eq(service.franchiseId, ctx.franchiseId), isNull(service.deletedAt)))
    .groupBy(service.id, service.name, serviceCategory.name, service.gender, service.price)
    .orderBy(
      desc(sql`coalesce(sum(case when ${invoice.id} is not null then ${invoiceItem.quantity} else 0 end), 0)`),
      asc(service.name),
    )
}

export async function categoryPerformance(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  return db
    .select({
      category: serviceCategory.name,
      unitsSold: sql<number>`coalesce(sum(${invoiceItem.quantity}), 0)::int`,
      revenue: sql<string>`coalesce(sum(${invoiceItem.lineTotal}), 0)::text`,
    })
    .from(invoiceItem)
    .innerJoin(invoice, eq(invoice.id, invoiceItem.invoiceId))
    .innerJoin(service, eq(service.id, invoiceItem.serviceId))
    .innerJoin(serviceCategory, eq(serviceCategory.id, service.categoryId))
    .where(inPeriod(branchId, from, to, ctx))
    .groupBy(serviceCategory.name)
    .orderBy(desc(sql`coalesce(sum(${invoiceItem.lineTotal}), 0)`))
}

// -------------------------------------------------------------------- staff

export async function staffPerformance(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  return db
    .select({
      staffId: staff.id,
      name: staff.name,
      branchName: branch.name,
      serviceRevenue: sql<string>`coalesce(sum(case when ${invoiceItem.itemType} <> 'product' then ${invoiceItem.lineTotal} else 0 end), 0)::text`,
      productSales: sql<string>`coalesce(sum(case when ${invoiceItem.itemType} = 'product' then ${invoiceItem.lineTotal} else 0 end), 0)::text`,
      commission: sql<string>`coalesce(sum(${invoiceItem.commissionAmount}), 0)::text`,
      clientsServed: countDistinct(invoiceItem.invoiceId),
      itemsPerformed: sql<number>`coalesce(sum(${invoiceItem.quantity}), 0)::int`,
    })
    .from(invoiceItem)
    .innerJoin(invoice, eq(invoice.id, invoiceItem.invoiceId))
    .innerJoin(staff, eq(staff.id, invoiceItem.staffId))
    .innerJoin(branch, eq(branch.id, staff.branchId))
    .where(and(inPeriod(branchId, from, to, ctx), isNull(staff.deletedAt)))
    .groupBy(staff.id, staff.name, branch.name)
    .orderBy(desc(sql`coalesce(sum(${invoiceItem.lineTotal}), 0)`))
}

// ---------------------------------------------------------------- customers

export async function customerSegments(ctx: Ctx) {
  const rows = await db
    .select({ category: customer.category, isActive: customer.isActive, n: count() })
    .from(customer)
    .where(and(eq(customer.franchiseId, ctx.franchiseId), isNull(customer.deletedAt)))
    .groupBy(customer.category, customer.isActive)

  const out = {
    total: 0,
    new: 0, regular: 0,
    active: 0, inactive: 0,
    lapsedRegular: 0,
  }
  for (const r of rows) {
    const n = Number(r.n)
    out.total += n
    // 'vip' is retired; a legacy row counts as the regular it always was.
    const category = r.category === 'new' ? 'new' : 'regular'
    out[category] += n
    if (r.isActive) out.active += n
    else {
      out.inactive += n
      // The genuinely actionable number: customers who kept coming back and
      // then stopped. This is the win-back list.
      if (category === 'regular') out.lapsedRegular += n
    }
  }

  /**
   * Membership standing, counted separately - it is a different question from
   * how often somebody visits, and the two must not be conflated on a report
   * any more than they are on the Customers page.
   */
  const memberRows = await db
    .select({
      members: sql<number>`count(*) filter (where ${IS_MEMBER_NOW})::int`,
      pastMembers: sql<number>`count(*) filter (where ${IS_PAST_MEMBER})::int`,
    })
    .from(customer)
    .where(and(eq(customer.franchiseId, ctx.franchiseId), isNull(customer.deletedAt)))

  return {
    ...out,
    members: Number(memberRows[0]?.members ?? 0),
    pastMembers: Number(memberRows[0]?.pastMembers ?? 0),
  }
}

export async function customerActivity(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  const [visiting, newlyRegistered, spend] = await Promise.all([
    db.select({ n: countDistinct(invoice.customerId) })
      .from(invoice).where(inPeriod(branchId, from, to, ctx)),
    db.select({ n: count() }).from(customer).where(and(
      eq(customer.franchiseId, ctx.franchiseId),
      isNull(customer.deletedAt),
      gte(customer.createdAt, from),
      lt(customer.createdAt, to),
    )),
    db.select({
      total: sum(invoice.totalAmount),
      bills: countDistinct(invoice.id),
      anonymous: sql<number>`count(distinct case when ${invoice.customerId} is null then ${invoice.id} end)::int`,
    }).from(invoice).where(inPeriod(branchId, from, to, ctx)),
  ])

  const bills = Number(spend[0]?.bills ?? 0)
  return {
    customersVisited: Number(visiting[0]?.n ?? 0),
    newCustomers: Number(newlyRegistered[0]?.n ?? 0),
    anonymousBills: Number(spend[0]?.anonymous ?? 0),
    totalBills: bills,
  }
}

/** The customers worth the most, for a targeted campaign. */
export async function topCustomers(ctx: Ctx, branchId: string | null, from: Date, to: Date, limit = 20) {
  return db
    .select({
      customerId: customer.id,
      name: customer.name,
      phone: customer.phone,
      category: customer.category,
      visits: countDistinct(invoice.id),
      spent: sum(invoice.totalAmount),
    })
    .from(invoice)
    .innerJoin(customer, eq(customer.id, invoice.customerId))
    .where(inPeriod(branchId, from, to, ctx))
    .groupBy(customer.id, customer.name, customer.phone, customer.category)
    .orderBy(desc(sql`sum(${invoice.totalAmount})`))
    .limit(limit)
}

// ----------------------------------------------------------------- branches

/**
 * AN ARCHIVED BRANCH STILL COUNTS, IF IT TRADED IN THE PERIOD.
 *
 * This used to filter `isNull(branch.deletedAt)` like every operational query,
 * and that was wrong here in a way that produced no error. Archiving a branch
 * removed its past revenue from this report while the franchise total, which
 * is summed from invoices, still included it - so the branch rows stopped
 * adding up to the total and nothing said why.
 *
 * The rule instead: show a branch if it is active, OR if it took money in the
 * period being reported. An archived branch that traded appears, flagged, and
 * the figures reconcile. An archived branch that did not trade stays out, so
 * the report is not padded with rows of zeroes.
 */
export async function branchComparison(ctx: Ctx, from: Date, to: Date) {
  return db
    .select({
      branchId: branch.id,
      code: branch.code,
      name: branch.name,
      settings: branch.settings,
      isArchived: sql<boolean>`${branch.deletedAt} is not null`,
      revenue: sql<string>`coalesce(sum(${invoice.totalAmount}), 0)::text`,
      bills: sql<number>`count(distinct ${invoice.id})::int`,
      discounts: sql<string>`coalesce(sum(${invoice.discountAmount}), 0)::text`,
    })
    .from(branch)
    .leftJoin(invoice, and(
      eq(invoice.branchId, branch.id),
      eq(invoice.status, 'completed'),
      gte(invoice.createdAt, from),
      lt(invoice.createdAt, to),
    ))
    .where(eq(branch.franchiseId, ctx.franchiseId))
    .groupBy(branch.id, branch.code, branch.name, branch.settings, branch.deletedAt)
    .having(sql`${branch.deletedAt} is null or count(${invoice.id}) > 0`)
    .orderBy(desc(sql`coalesce(sum(${invoice.totalAmount}), 0)`))
}

// -------------------------------------------------------------- memberships

/**
 * MEMBERSHIP REPORTING RESTS ON ONE DISTINCTION.
 *
 *   Actual revenue           - the fee collected, an invoice_item of type
 *                              'membership'. This is money in the till.
 *   Membership service value - the list value of work handed over against an
 *                              allowance, recorded in membership_redemption.
 *                              This is NOT revenue and is never added to it.
 *                              It is what honouring the plan costs.
 *
 * Conflating the two would report a salon as earning the money twice: once
 * when the plan was sold, and again every time it was used.
 */

/** Plans sold in the period, by tier. Revenue is the fee actually charged. */
export async function membershipSales(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  const rows = await db
    .select({
      tier: membershipPlan.tier,
      planName: membershipPlan.name,
      sold: sql<number>`count(distinct ${membership.id})::int`,
      /**
       * The fee from the bill, not the plan's list price. A plan repriced
       * later must not rewrite what an earlier member was actually charged.
       * Null for a membership backfilled outside a bill, which is why this is
       * a LEFT join and coalesces to zero.
       */
      revenue: sql<string>`coalesce(sum(${invoiceItem.lineTotal}), 0)::text`,
    })
    .from(membership)
    .innerJoin(membershipPlan, eq(membershipPlan.id, membership.planId))
    .innerJoin(customer, eq(customer.id, membership.customerId))
    .leftJoin(invoiceItem, and(
      eq(invoiceItem.invoiceId, membership.invoiceId),
      eq(invoiceItem.membershipPlanId, membership.planId),
    ))
    .where(and(
      eq(customer.franchiseId, ctx.franchiseId),
      branchId ? eq(membership.branchId, branchId) : undefined,
      gte(membership.createdAt, from),
      lt(membership.createdAt, to),
    ))
    .groupBy(membershipPlan.tier, membershipPlan.name)

  return rows.map((r) => ({
    tier: r.tier,
    planName: r.planName,
    sold: Number(r.sold),
    revenue: r.revenue,
  }))
}

/** Plans sold per day, for the trend. */
export async function membershipSalesDaily(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  const local = sql`(${membership.createdAt} at time zone 'Asia/Kolkata')`

  const rows = await db
    .select({
      date: sql<string>`${local}::date::text`,
      sold: sql<number>`count(distinct ${membership.id})::int`,
      revenue: sql<string>`coalesce(sum(${invoiceItem.lineTotal}), 0)::text`,
    })
    .from(membership)
    .innerJoin(customer, eq(customer.id, membership.customerId))
    .leftJoin(invoiceItem, and(
      eq(invoiceItem.invoiceId, membership.invoiceId),
      eq(invoiceItem.membershipPlanId, membership.planId),
    ))
    .where(and(
      eq(customer.franchiseId, ctx.franchiseId),
      branchId ? eq(membership.branchId, branchId) : undefined,
      gte(membership.createdAt, from),
      lt(membership.createdAt, to),
    ))
    .groupBy(sql`${local}::date`)
    .orderBy(asc(sql`${local}::date`))

  return rows.map((r) => ({ date: r.date, sold: Number(r.sold), revenue: r.revenue }))
}

/**
 * Where every membership stands RIGHT NOW, by tier.
 *
 * Deliberately not period-scoped: "how many members do I have" is a question
 * about today, not about the month being reported on. `expiringSoon` is the
 * one that earns the report its keep - a membership that lapses unnoticed is
 * a renewal nobody asked for.
 */
export async function membershipStanding(ctx: Ctx, branchId: string | null, withinDays = 30) {
  const rows = await db
    .select({
      tier: membershipPlan.tier,
      active: sql<number>`count(*) filter (where ${membership.status} = 'active' and ${membership.endDate} >= current_date)::int`,
      expired: sql<number>`count(*) filter (where ${membership.status} = 'expired' or (${membership.status} = 'active' and ${membership.endDate} < current_date))::int`,
      cancelled: sql<number>`count(*) filter (where ${membership.status} = 'cancelled')::int`,
      /*
        * The window is cast explicitly. Bound bare, the driver sends it as an
        * untyped parameter and Postgres refuses with "operator is not unique:
        * date + unknown" - it cannot tell an integer number of days from an
        * interval.
        */
      expiringSoon: sql<number>`count(*) filter (
        where ${membership.status} = 'active'
          and ${membership.endDate} >= current_date
          and ${membership.endDate} < current_date + ${withinDays}::int
      )::int`,
      total: sql<number>`count(*)::int`,
    })
    .from(membership)
    .innerJoin(membershipPlan, eq(membershipPlan.id, membership.planId))
    .innerJoin(customer, eq(customer.id, membership.customerId))
    .where(and(
      eq(customer.franchiseId, ctx.franchiseId),
      branchId ? eq(membership.branchId, branchId) : undefined,
    ))
    .groupBy(membershipPlan.tier)

  return rows.map((r) => ({
    tier: r.tier,
    active: Number(r.active),
    expired: Number(r.expired),
    cancelled: Number(r.cancelled),
    expiringSoon: Number(r.expiringSoon),
    total: Number(r.total),
  }))
}

/** Named list of memberships about to lapse, so somebody can call them. */
export async function membershipsExpiringSoon(
  ctx: Ctx, branchId: string | null, withinDays = 30, limit = 50,
) {
  return db
    .select({
      membershipId: membership.id,
      customerName: customer.name,
      phone: customer.phone,
      tier: membershipPlan.tier,
      planName: membershipPlan.name,
      endDate: membership.endDate,
      haircutsRemaining: membership.haircutsRemaining,
      standardPicksRemaining: membership.standardPicksRemaining,
      premiumPicksRemaining: membership.premiumPicksRemaining,
    })
    .from(membership)
    .innerJoin(membershipPlan, eq(membershipPlan.id, membership.planId))
    .innerJoin(customer, eq(customer.id, membership.customerId))
    .where(and(
      eq(customer.franchiseId, ctx.franchiseId),
      branchId ? eq(membership.branchId, branchId) : undefined,
      eq(membership.status, 'active'),
      gte(membership.endDate, sql`current_date`),
      // Cast for the same reason as membershipStanding above.
      lt(membership.endDate, sql`current_date + ${withinDays}::int`),
    ))
    .orderBy(asc(membership.endDate))
    .limit(limit)
}

/**
 * Benefits actually spent in the period, by tier and kind.
 *
 * `serviceValue` is the list value the salon handed over. It belongs nowhere
 * near a revenue total - see the note at the top of this section.
 */
export async function membershipRedemptions(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  const rows = await db
    .select({
      tier: membershipPlan.tier,
      kind: membershipRedemption.kind,
      count: sql<number>`count(*)::int`,
      serviceValue: sql<string>`coalesce(sum(${membershipRedemption.amount}), 0)::text`,
    })
    .from(membershipRedemption)
    .innerJoin(membership, eq(membership.id, membershipRedemption.membershipId))
    .innerJoin(membershipPlan, eq(membershipPlan.id, membership.planId))
    .innerJoin(customer, eq(customer.id, membership.customerId))
    .where(and(
      eq(customer.franchiseId, ctx.franchiseId),
      branchId ? eq(membership.branchId, branchId) : undefined,
      gte(membershipRedemption.createdAt, from),
      lt(membershipRedemption.createdAt, to),
    ))
    .groupBy(membershipPlan.tier, membershipRedemption.kind)

  return rows.map((r) => ({
    tier: r.tier,
    kind: r.kind,
    count: Number(r.count),
    serviceValue: r.serviceValue,
  }))
}

/**
 * How much of what members were sold they have actually used.
 *
 * Granted counts come off the PLAN and remaining off the MEMBERSHIP, so this
 * is exact rather than inferred from the ledger. Low utilisation is not
 * automatically good news: an unused benefit is a customer who did not come
 * back, and they are the least likely to renew.
 */
export async function membershipUtilisation(ctx: Ctx, branchId: string | null) {
  const rows = await db
    .select({
      tier: membershipPlan.tier,
      members: sql<number>`count(*)::int`,
      haircutsGranted: sql<number>`coalesce(sum(${membershipPlan.freeHaircuts}), 0)::int`,
      haircutsLeft: sql<number>`coalesce(sum(${membership.haircutsRemaining}), 0)::int`,
      standardGranted: sql<number>`coalesce(sum(${membershipPlan.standardPicks}), 0)::int`,
      standardLeft: sql<number>`coalesce(sum(${membership.standardPicksRemaining}), 0)::int`,
      premiumGranted: sql<number>`coalesce(sum(${membershipPlan.premiumPicks}), 0)::int`,
      premiumLeft: sql<number>`coalesce(sum(${membership.premiumPicksRemaining}), 0)::int`,
      billBenefitUsed: sql<number>`count(*) filter (where ${membership.billDiscountUsed})::int`,
      billBenefitOffered: sql<number>`count(*) filter (where ${membershipPlan.billDiscountAmount} > 0)::int`,
    })
    .from(membership)
    .innerJoin(membershipPlan, eq(membershipPlan.id, membership.planId))
    .innerJoin(customer, eq(customer.id, membership.customerId))
    .where(and(
      eq(customer.franchiseId, ctx.franchiseId),
      branchId ? eq(membership.branchId, branchId) : undefined,
      eq(membership.status, 'active'),
      gte(membership.endDate, sql`current_date`),
    ))
    .groupBy(membershipPlan.tier)

  return rows.map((r) => ({
    tier: r.tier,
    members: Number(r.members),
    haircutsGranted: Number(r.haircutsGranted),
    haircutsLeft: Number(r.haircutsLeft),
    standardGranted: Number(r.standardGranted),
    standardLeft: Number(r.standardLeft),
    premiumGranted: Number(r.premiumGranted),
    premiumLeft: Number(r.premiumLeft),
    billBenefitUsed: Number(r.billBenefitUsed),
    billBenefitOffered: Number(r.billBenefitOffered),
  }))
}

/**
 * Sales in the period that went to somebody who had held a plan before.
 *
 * A renewal is defined by the CUSTOMER, not by dates lining up: anyone buying
 * their second or later membership is renewing, whether they did it the day
 * the last one lapsed or three months later. Anything stricter would report a
 * salon as losing members it had in fact won back.
 *
 * The outer columns are written out in full - see IS_MEMBER_NOW above for what
 * happens to an interpolated column reference inside a correlated subquery.
 */
export async function membershipRenewals(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  const rows = await db
    .select({
      renewals: sql<number>`count(*) filter (where exists (
        select 1 from membership prior
         where prior.customer_id = "membership"."customer_id"
           and prior.id <> "membership"."id"
           and prior.created_at < "membership"."created_at"
      ))::int`,
      sold: sql<number>`count(*)::int`,
    })
    .from(membership)
    .innerJoin(customer, eq(customer.id, membership.customerId))
    .where(and(
      eq(customer.franchiseId, ctx.franchiseId),
      branchId ? eq(membership.branchId, branchId) : undefined,
      gte(membership.createdAt, from),
      lt(membership.createdAt, to),
    ))

  return {
    renewals: Number(rows[0]?.renewals ?? 0),
    sold: Number(rows[0]?.sold ?? 0),
  }
}

// ---------------------------------------------------- franchise comparison

/** Customers seen at each branch, split into first-timers and returners. */
export async function customerMixByBranch(ctx: Ctx, from: Date, to: Date) {
  const start = sql`${from.toISOString()}::timestamptz`

  const rows = await db
    .select({
      branchId: invoice.branchId,
      customers: sql<number>`count(distinct ${invoice.customerId})::int`,
      newCustomers: sql<number>`count(distinct case when ${customer.firstVisitAt} >= ${start} then ${customer.id} end)::int`,
      returningCustomers: sql<number>`count(distinct case when ${customer.firstVisitAt} < ${start} then ${customer.id} end)::int`,
    })
    .from(invoice)
    .innerJoin(customer, eq(customer.id, invoice.customerId))
    .where(inPeriod(null, from, to, ctx))
    .groupBy(invoice.branchId)

  return new Map(rows.map((r) => [r.branchId, {
    customers: Number(r.customers),
    newCustomers: Number(r.newCustomers),
    returningCustomers: Number(r.returningCustomers),
  }]))
}

/** Service against product against membership fee, per branch. */
export async function revenueMixByBranch(ctx: Ctx, from: Date, to: Date) {
  const rows = await db
    .select({
      branchId: invoice.branchId,
      services: sql<string>`coalesce(sum(case when ${invoiceItem.itemType} not in ('product', 'membership') then ${invoiceItem.lineTotal} else 0 end), 0)::text`,
      products: sql<string>`coalesce(sum(case when ${invoiceItem.itemType} = 'product' then ${invoiceItem.lineTotal} else 0 end), 0)::text`,
      memberships: sql<string>`coalesce(sum(case when ${invoiceItem.itemType} = 'membership' then ${invoiceItem.lineTotal} else 0 end), 0)::text`,
      membershipsSold: sql<number>`count(*) filter (where ${invoiceItem.itemType} = 'membership')::int`,
      benefitsGiven: sql<string>`coalesce(sum(${invoiceItem.benefitAmount}), 0)::text`,
    })
    .from(invoiceItem)
    .innerJoin(invoice, eq(invoice.id, invoiceItem.invoiceId))
    .where(inPeriod(null, from, to, ctx))
    .groupBy(invoice.branchId)

  return new Map(rows.map((r) => [r.branchId, {
    services: r.services,
    products: r.products,
    memberships: r.memberships,
    membershipsSold: Number(r.membershipsSold),
    benefitsGiven: r.benefitsGiven,
  }]))
}

/** Head count and the strongest performer at each branch. */
export async function staffByBranch(ctx: Ctx, from: Date, to: Date) {
  const rows = await db
    .select({
      branchId: staff.branchId,
      name: staff.name,
      // Performance, so a membership-covered line counts at full service value
      // - the same basis as the leaderboard. See staff.repo.ts.
      revenue: sql<string>`coalesce(sum(${invoiceItem.lineTotal} + ${invoiceItem.benefitAmount}), 0)::text`,
    })
    .from(staff)
    .leftJoin(invoiceItem, eq(invoiceItem.staffId, staff.id))
    .leftJoin(invoice, and(
      eq(invoice.id, invoiceItem.invoiceId),
      eq(invoice.franchiseId, ctx.franchiseId),
      eq(invoice.status, 'completed'),
      gte(invoice.createdAt, from),
      lt(invoice.createdAt, to),
    ))
    .where(and(
      eq(staff.franchiseId, ctx.franchiseId),
      isNull(staff.deletedAt),
      eq(staff.isActive, true),
    ))
    .groupBy(staff.branchId, staff.id, staff.name)

  const byBranch = new Map<
    string,
    { headcount: number; top: { name: string; revenue: string } | null }
  >()
  for (const r of rows) {
    const entry = byBranch.get(r.branchId) ?? { headcount: 0, top: null }
    entry.headcount += 1
    if (!entry.top || Number(r.revenue) > Number(entry.top.revenue)) {
      entry.top = { name: r.name, revenue: r.revenue }
    }
    byBranch.set(r.branchId, entry)
  }
  return byBranch
}

/** Stock pressure per branch. Not a cost figure - a "what runs out" figure. */
export async function stockByBranch(ctx: Ctx) {
  const rows = await db
    .select({
      branchId: inventoryItem.branchId,
      lowStock: sql<number>`count(*) filter (where ${inventoryItem.currentStock} <= ${inventoryItem.minStockLevel})::int`,
      stockValue: sql<string>`coalesce(sum(${inventoryItem.currentStock} * ${product.costPrice}), 0)::text`,
    })
    .from(inventoryItem)
    .innerJoin(product, eq(product.id, inventoryItem.productId))
    .where(and(
      eq(product.franchiseId, ctx.franchiseId),
      isNull(product.deletedAt),
      eq(product.isActive, true),
    ))
    .groupBy(inventoryItem.branchId)

  return new Map(rows.map((r) => [r.branchId, {
    lowStock: Number(r.lowStock),
    stockValue: r.stockValue,
  }]))
}

// ----------------------------------------------------- customer experience

/**
 * Ratings per branch, over any window.
 *
 * Reviews arrive from Google Business Profile, which is inert until the
 * restricted scope is granted - so an empty result here is the normal state
 * today. The service layer says so rather than drawing an empty chart.
 */
export async function ratingsByBranch(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  const rows = await db
    .select({
      branchId: review.branchId,
      branchName: branch.name,
      branchCode: branch.code,
      reviews: sql<number>`count(*)::int`,
      averageRating: sql<string>`coalesce(round(avg(${review.rating})::numeric, 2), 0)::text`,
      positive: sql<number>`count(*) filter (where ${review.rating} >= 4)::int`,
      neutral: sql<number>`count(*) filter (where ${review.rating} = 3)::int`,
      negative: sql<number>`count(*) filter (where ${review.rating} <= 2)::int`,
      replied: sql<number>`count(*) filter (where ${review.replyStatus} = 'sent')::int`,
      awaiting: sql<number>`count(*) filter (where ${review.replyStatus} = 'awaiting_approval')::int`,
    })
    .from(review)
    .innerJoin(branch, eq(branch.id, review.branchId))
    .where(and(
      eq(branch.franchiseId, ctx.franchiseId),
      branchId ? eq(review.branchId, branchId) : undefined,
      gte(review.postedAt, from),
      lt(review.postedAt, to),
    ))
    .groupBy(review.branchId, branch.name, branch.code)

  return rows.map((r) => ({
    branchId: r.branchId,
    branchName: r.branchName,
    branchCode: r.branchCode,
    reviews: Number(r.reviews),
    averageRating: r.averageRating,
    positive: Number(r.positive),
    neutral: Number(r.neutral),
    negative: Number(r.negative),
    replied: Number(r.replied),
    awaiting: Number(r.awaiting),
  }))
}

/** The full rating distribution, for the whole franchise or one branch. */
export async function ratingSpread(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  const rows = await db
    .select({ rating: review.rating, n: sql<number>`count(*)::int` })
    .from(review)
    .innerJoin(branch, eq(branch.id, review.branchId))
    .where(and(
      eq(branch.franchiseId, ctx.franchiseId),
      branchId ? eq(review.branchId, branchId) : undefined,
      gte(review.postedAt, from),
      lt(review.postedAt, to),
    ))
    .groupBy(review.rating)

  const spread: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  for (const r of rows) spread[r.rating] = Number(r.n)
  return spread
}

/** Monthly rating trend, over however many months back the caller asks for. */
export async function ratingTrend(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  const local = sql`(${review.postedAt} at time zone 'Asia/Kolkata')`

  const rows = await db
    .select({
      month: sql<string>`to_char(date_trunc('month', ${local}), 'YYYY-MM')`,
      reviews: sql<number>`count(*)::int`,
      averageRating: sql<string>`coalesce(round(avg(${review.rating})::numeric, 2), 0)::text`,
    })
    .from(review)
    .innerJoin(branch, eq(branch.id, review.branchId))
    .where(and(
      eq(branch.franchiseId, ctx.franchiseId),
      branchId ? eq(review.branchId, branchId) : undefined,
      gte(review.postedAt, from),
      lt(review.postedAt, to),
    ))
    .groupBy(sql`date_trunc('month', ${local})`)
    .orderBy(asc(sql`date_trunc('month', ${local})`))

  return rows.map((r) => ({
    month: r.month,
    reviews: Number(r.reviews),
    averageRating: r.averageRating,
  }))
}

/** Whether reviews are wired up at all, so a report can say so honestly. */
export async function reviewCoverage(ctx: Ctx) {
  const rows = await db
    .select({
      branches: sql<number>`count(*)::int`,
      linked: sql<number>`count(*) filter (where ${branch.googleLocationId} is not null)::int`,
    })
    .from(branch)
    .where(and(eq(branch.franchiseId, ctx.franchiseId), isNull(branch.deletedAt)))

  return {
    branches: Number(rows[0]?.branches ?? 0),
    linked: Number(rows[0]?.linked ?? 0),
  }
}

// -------------------------------------------------- deepening the originals

/**
 * Takings by hour of the day, in salon time.
 *
 * A staffing question rather than a discount one: the hour with the most bills
 * is the hour that needs a second pair of hands, and dead hours at either end
 * of the day are where opening times get reconsidered.
 */
export async function hourlyPattern(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  const local = sql`(${invoice.createdAt} at time zone 'Asia/Kolkata')`

  const rows = await db
    .select({
      hour: sql<number>`extract(hour from ${local})::int`,
      revenue: sql<string>`coalesce(sum(${invoice.totalAmount}), 0)::text`,
      bills: sql<number>`count(distinct ${invoice.id})::int`,
    })
    .from(invoice)
    .where(inPeriod(branchId, from, to, ctx))
    .groupBy(sql`extract(hour from ${local})`)
    .orderBy(asc(sql`extract(hour from ${local})`))

  return rows.map((r) => ({
    hour: Number(r.hour),
    revenue: r.revenue,
    bills: Number(r.bills),
  }))
}

/**
 * Customers who used to come and have gone quiet. The win-back call list.
 *
 * Named rather than counted, because a number tells an owner they have a
 * problem and a list lets them do something about it that afternoon.
 */
export async function atRiskCustomers(ctx: Ctx, quietSince: Date, limit = 25) {
  return db
    .select({
      customerId: customer.id,
      name: customer.name,
      phone: customer.phone,
      totalVisits: customer.totalVisits,
      totalSpent: customer.totalSpent,
      lastVisitAt: customer.lastVisitAt,
      isMember: sql<boolean>`${IS_MEMBER_NOW}`,
    })
    .from(customer)
    .where(and(
      eq(customer.franchiseId, ctx.franchiseId),
      isNull(customer.deletedAt),
      // Somebody who came back at least twice: a single visit is not a habit
      // that can be said to have lapsed.
      gte(customer.totalVisits, 2),
      isNotNull(customer.lastVisitAt),
      lt(customer.lastVisitAt, quietSince),
    ))
    .orderBy(desc(customer.totalSpent))
    .limit(limit)
}

/**
 * The three figures a membership report must never conflate, measured on the
 * invoice lines that actually carried a benefit.
 *
 *   collected     - cash taken on those lines, after the allowance came off.
 *   benefit       - list value the allowance absorbed. NOT revenue.
 *   commissionable - collected + benefit, which is exactly the base the
 *                    pricing engine uses. A stylist is paid on the work they
 *                    did, not on what the customer happened to owe.
 */
export async function benefitLineTotals(
  ctx: Ctx, branchId: string | null, from: Date, to: Date,
) {
  const rows = await db
    .select({
      lines: sql<number>`count(*)::int`,
      collected: sql<string>`coalesce(sum(${invoiceItem.lineTotal}), 0)::text`,
      benefit: sql<string>`coalesce(sum(${invoiceItem.benefitAmount}), 0)::text`,
      commissionable: sql<string>`coalesce(sum(${invoiceItem.lineTotal} + ${invoiceItem.benefitAmount}), 0)::text`,
      commission: sql<string>`coalesce(sum(${invoiceItem.commissionAmount}), 0)::text`,
    })
    .from(invoiceItem)
    .innerJoin(invoice, eq(invoice.id, invoiceItem.invoiceId))
    .where(and(inPeriod(branchId, from, to, ctx), gt(invoiceItem.benefitAmount, '0')))

  const r = rows[0]
  return {
    lines: Number(r?.lines ?? 0),
    collected: r?.collected ?? '0.00',
    benefit: r?.benefit ?? '0.00',
    commissionable: r?.commissionable ?? '0.00',
    commission: r?.commission ?? '0.00',
  }
}
