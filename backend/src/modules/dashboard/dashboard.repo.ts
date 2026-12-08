import { and, asc, countDistinct, desc, eq, gte, isNull, lt, sql, sum } from 'drizzle-orm'
import { db } from '../../db/client.js'
import {
  branch, customer, invoice, invoiceItem, service, staff,
} from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'

/**
 * Every query here is bounded by franchise, and by branch unless the caller is
 * a Super Owner looking across the chain.
 *
 * All period boundaries arrive as real Date objects computed in Asia/Kolkata by
 * the service layer - "this month" for a Mumbai salon is not the UTC month, and
 * a dashboard that resets at 5:30 AM would be quietly wrong every single day.
 */

const branchFilter = (branchId: string | null) =>
  branchId ? eq(invoice.branchId, branchId) : undefined

export async function revenueBetween(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  const rows = await db
    .select({
      revenue: sum(invoice.totalAmount),
      bills: countDistinct(invoice.id),
    })
    .from(invoice)
    .where(and(
      eq(invoice.franchiseId, ctx.franchiseId),
      branchFilter(branchId),
      eq(invoice.status, 'completed'),
      gte(invoice.createdAt, from),
      lt(invoice.createdAt, to),
    ))

  return {
    revenue: rows[0]?.revenue ?? '0.00',
    bills: Number(rows[0]?.bills ?? 0),
  }
}

/** Daily totals for the trend chart. Grouped in salon-local time. */
export async function dailyRevenue(ctx: Ctx, branchId: string | null, from: Date, to: Date) {
  const rows = await db
    .select({
      date: sql<string>`(${invoice.createdAt} at time zone 'Asia/Kolkata')::date::text`,
      amount: sum(invoice.totalAmount),
    })
    .from(invoice)
    .where(and(
      eq(invoice.franchiseId, ctx.franchiseId),
      branchFilter(branchId),
      eq(invoice.status, 'completed'),
      gte(invoice.createdAt, from),
      lt(invoice.createdAt, to),
    ))
    .groupBy(sql`(${invoice.createdAt} at time zone 'Asia/Kolkata')::date`)
    .orderBy(asc(sql`(${invoice.createdAt} at time zone 'Asia/Kolkata')::date`))

  return rows.map((r) => ({ date: r.date, amount: r.amount ?? '0.00' }))
}

/**
 * What is actually being sold, and what it is worth.
 *
 * The figure here is the service's own value: line total with the membership
 * allowance added back. A cut covered by a member's free haircut still tells
 * an owner that the cut was sold - reporting it at 0.00 made popular services
 * look worthless the moment memberships started selling, which is the exact
 * opposite of what this card is for.
 *
 * This is deliberately NOT the revenue figure. Revenue lives in the KPIs and
 * in Reports, and stays net of benefits.
 */
/**
 * How many people came in, per salon-local day.
 *
 * A VISIT IS A COMPLETED BILL, not a distinct customer. One person who comes
 * twice in a day is two visits, which is what "how many people came today"
 * means to somebody standing in the salon counting chairs - and it is the only
 * measure that can include anonymous walk-ins at all, since they have no
 * customer row to be distinct on.
 *
 * `customers` and `walkIns` are returned alongside so the split is visible
 * rather than inferred: a day that is mostly walk-ins is a day the salon is
 * not capturing numbers, which is worth seeing.
 *
 * Grouped in Asia/Kolkata, like every other daily figure here. On UTC
 * boundaries the count would roll over at 05:30 and the graph would disagree
 * with the takings beside it.
 */
export async function footfallByDay(
  ctx: Ctx,
  branchId: string | null,
  from: Date,
  to: Date,
) {
  const localDay = sql`(${invoice.createdAt} at time zone 'Asia/Kolkata')::date`

  const rows = await db
    .select({
      date: sql<string>`${localDay}::text`,
      visits: sql<number>`count(*)::int`,
      customers: sql<number>`count(distinct ${invoice.customerId})::int`,
      walkIns: sql<number>`count(*) filter (where ${invoice.customerId} is null)::int`,
    })
    .from(invoice)
    .where(and(
      eq(invoice.franchiseId, ctx.franchiseId),
      branchFilter(branchId),
      eq(invoice.status, 'completed'),
      gte(invoice.createdAt, from),
      lt(invoice.createdAt, to),
    ))
    .groupBy(localDay)
    .orderBy(asc(localDay))

  return rows.map((r) => ({
    date: r.date,
    visits: Number(r.visits ?? 0),
    customers: Number(r.customers ?? 0),
    walkIns: Number(r.walkIns ?? 0),
  }))
}

export async function topServices(ctx: Ctx, branchId: string | null, from: Date, to: Date, limit = 5) {
  return db
    .select({
      serviceId: invoiceItem.serviceId,
      name: service.name,
      count: sql<number>`sum(${invoiceItem.quantity})::int`,
      revenue: sql<string>`coalesce(sum(${invoiceItem.lineTotal} + ${invoiceItem.benefitAmount}), 0)::numeric(12,2)::text`,
    })
    .from(invoiceItem)
    .innerJoin(invoice, eq(invoice.id, invoiceItem.invoiceId))
    .innerJoin(service, eq(service.id, invoiceItem.serviceId))
    .where(and(
      eq(invoice.franchiseId, ctx.franchiseId),
      branchFilter(branchId),
      eq(invoice.status, 'completed'),
      gte(invoice.createdAt, from),
      lt(invoice.createdAt, to),
    ))
    .groupBy(invoiceItem.serviceId, service.name)
    .orderBy(desc(sql`sum(${invoiceItem.quantity})`))
    .limit(limit)
}

export async function newCustomers(ctx: Ctx, from: Date, to: Date) {
  const rows = await db
    .select({ n: countDistinct(customer.id) })
    .from(customer)
    .where(and(
      eq(customer.franchiseId, ctx.franchiseId),
      isNull(customer.deletedAt),
      gte(customer.createdAt, from),
      lt(customer.createdAt, to),
    ))
  return Number(rows[0]?.n ?? 0)
}

export async function customerTotals(ctx: Ctx) {
  const rows = await db
    .select({ n: countDistinct(customer.id) })
    .from(customer)
    .where(and(eq(customer.franchiseId, ctx.franchiseId), isNull(customer.deletedAt)))
  return Number(rows[0]?.n ?? 0)
}

export async function staffCount(ctx: Ctx, branchId: string | null) {
  const rows = await db
    .select({ n: countDistinct(staff.id) })
    .from(staff)
    .where(and(
      eq(staff.franchiseId, ctx.franchiseId),
      branchId ? eq(staff.branchId, branchId) : undefined,
      eq(staff.isActive, true),
      isNull(staff.deletedAt),
    ))
  return Number(rows[0]?.n ?? 0)
}

/** Every branch in the franchise, with its monthly goal from settings. */
export async function branchesWithGoals(ctx: Ctx) {
  return db
    .select({
      id: branch.id,
      name: branch.name,
      code: branch.code,
      settings: branch.settings,
    })
    .from(branch)
    .where(and(eq(branch.franchiseId, ctx.franchiseId), isNull(branch.deletedAt)))
    .orderBy(asc(branch.code))
}

export async function revenueByBranch(ctx: Ctx, from: Date, to: Date) {
  const rows = await db
    .select({
      branchId: invoice.branchId,
      revenue: sum(invoice.totalAmount),
      bills: countDistinct(invoice.id),
    })
    .from(invoice)
    .where(and(
      eq(invoice.franchiseId, ctx.franchiseId),
      eq(invoice.status, 'completed'),
      gte(invoice.createdAt, from),
      lt(invoice.createdAt, to),
    ))
    .groupBy(invoice.branchId)

  return new Map(rows.map((r) => [r.branchId, {
    revenue: r.revenue ?? '0.00',
    bills: Number(r.bills ?? 0),
  }]))
}

/**
 * Today's bills for the receptionist home screen.
 *
 * Service and staff names are aggregated here rather than left to the client -
 * the mockup shows both per row, and fetching them per row would be an N+1 on
 * the first screen a receptionist opens every morning.
 */
export async function todaysBills(ctx: Ctx, branchId: string, from: Date, limit = 30) {
  return db
    .select({
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      customerName: customer.name,
      totalAmount: invoice.totalAmount,
      paymentMethod: invoice.paymentMethod,
      createdAt: invoice.createdAt,
      services: sql<string[]>`coalesce((
        select array_agg(distinct ii.name)
          from invoice_item ii
         where ii.invoice_id = ${invoice.id}
           and ii.item_type <> 'product'
      ), '{}')`,
      staffNames: sql<string[]>`coalesce((
        select array_agg(distinct st.name)
          from invoice_item ii
          join staff st on st.id = ii.staff_id
         where ii.invoice_id = ${invoice.id}
      ), '{}')`,
    })
    .from(invoice)
    .leftJoin(customer, eq(customer.id, invoice.customerId))
    .where(and(
      eq(invoice.franchiseId, ctx.franchiseId),
      eq(invoice.branchId, branchId),
      eq(invoice.status, 'completed'),
      gte(invoice.createdAt, from),
    ))
    .orderBy(desc(invoice.createdAt))
    .limit(limit)
}
