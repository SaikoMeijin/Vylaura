import {
  and, asc, countDistinct, desc, eq, gte, isNotNull, isNull, lt, or, sql, sum,
} from 'drizzle-orm'
import { db } from '../../db/client.js'
import { branch, invoice, invoiceItem, service, staff, staffPerformance } from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import { monthRange } from '../../lib/period.js'

const scope = (ctx: Ctx) =>
  and(eq(staff.franchiseId, ctx.franchiseId), isNull(staff.deletedAt))

/**
 * Scope for a WRITE: the caller's own branch as well as their franchise.
 *
 * Reads are listed with an explicit branch filter, but editing was scoped by
 * franchise alone - so an Owner at one branch could rename another branch's
 * staff, change their commission rate, or remove them. The rate one is the
 * dangerous half: it silently changes what somebody else's employee is paid.
 *
 * ctx.branchId is null only for a Super Owner, who spans the franchise.
 */
const writeScope = (ctx: Ctx) =>
  and(scope(ctx), ctx.branchId ? eq(staff.branchId, ctx.branchId) : undefined)

export async function list(ctx: Ctx, branchId: string | null, includeInactive = false) {
  return db
    .select({
      id: staff.id,
      name: staff.name,
      phone: staff.phone,
      branchId: staff.branchId,
      branchName: branch.name,
      commissionRate: staff.commissionRate,
      isActive: staff.isActive,
      userId: staff.userId,
    })
    .from(staff)
    .innerJoin(branch, eq(branch.id, staff.branchId))
    .where(and(
      scope(ctx),
      branchId ? eq(staff.branchId, branchId) : undefined,
      includeInactive ? undefined : eq(staff.isActive, true),
    ))
    .orderBy(asc(staff.name))
}

export async function findById(ctx: Ctx, id: string) {
  const rows = await db.select().from(staff)
    .where(and(scope(ctx), eq(staff.id, id))).limit(1)
  return rows[0] ?? null
}

export async function create(ctx: Ctx, input: {
  branchId: string
  name: string
  phone?: string | null
  commissionRate?: string
}) {
  const [row] = await db.insert(staff).values({
    franchiseId: ctx.franchiseId,
    branchId: input.branchId,
    name: input.name,
    phone: input.phone ?? null,
    commissionRate: input.commissionRate ?? '5.00',
  }).returning()
  return row!
}

export async function update(ctx: Ctx, id: string, patch: Record<string, unknown>) {
  const [row] = await db.update(staff)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(writeScope(ctx), eq(staff.id, id)))
    .returning()
  return row ?? null
}

/**
 * Soft delete. A hard delete would orphan every invoice line this person
 * performed, and those lines are what commission and the leaderboard are
 * built from.
 */
export async function softDelete(ctx: Ctx, id: string) {
  const [row] = await db.update(staff)
    .set({ deletedAt: new Date(), isActive: false })
    .where(and(writeScope(ctx), eq(staff.id, id)))
    .returning()
  return row ?? null
}

/**
 * Leaderboard for a month, computed LIVE from invoice lines.
 *
 * Voided invoices are excluded - otherwise a mis-billed sale would keep
 * inflating someone's rank and commission after it was cancelled.
 *
 * Ranked on service revenue + product sales combined, per the spec. Note that
 * commission is summed from the frozen per-line amounts rather than
 * recalculated, so a later change to someone's rate never rewrites what they
 * have already earned.
 *
 * MEMBERSHIP ALLOWANCES ARE ADDED BACK INTO serviceRevenue.
 *
 * This is a PERFORMANCE figure, not a revenue figure, and the two genuinely
 * differ. A stylist who cut a member's hair under their free-haircut benefit
 * did exactly the work they would have done for a paying walk-in - the salon
 * simply collected the money earlier, when the plan was sold. Reporting that
 * line at 0.00 pushed the person who served the most members to the bottom of
 * the board and understated their payout.
 *
 * Reports keep the net figure: /reports/revenue and /reports/staff are what an
 * accountant reads, and they must not be inflated by money already banked.
 */
export async function leaderboardLive(ctx: Ctx, opts: {
  branchId: string | null
  year: number
  month: number
}) {
  // Salon-local month, not UTC. With UTC boundaries a bill rung at 02:00 IST
  // on the 1st lands in the PREVIOUS month here but the CURRENT month on the
  // dashboard - the two screens stop reconciling, and commission is paid off
  // this one.
  const { from, to } = monthRange(opts.year, opts.month)

  const rows = await db
    .select({
      staffId: staff.id,
      staffName: staff.name,
      branchId: staff.branchId,
      serviceRevenue: sql<string>`coalesce(sum(case when ${invoice.id} is not null and ${invoiceItem.itemType} <> 'product' then ${invoiceItem.lineTotal} + ${invoiceItem.benefitAmount} else 0 end), 0)::numeric(12,2)::text`,
      productSales: sql<string>`coalesce(sum(case when ${invoice.id} is not null and ${invoiceItem.itemType} = 'product' then ${invoiceItem.lineTotal} else 0 end), 0)::numeric(12,2)::text`,
      commissionEarned: sql<string>`coalesce(sum(case when ${invoice.id} is not null then ${invoiceItem.commissionAmount} else 0 end), 0)::numeric(12,2)::text`,
      clientsServed: sql<number>`count(distinct case when ${invoice.id} is not null then ${invoiceItem.invoiceId} end)::int`,
      /**
       * Tips are NOT revenue and NOT commission - they are the customer's
       * money, already the stylist's. Summed here purely so the Staff page can
       * show what somebody took home on top of what they are owed, and kept
       * out of serviceRevenue and productSales so it can never reach the
       * ranking or a payout figure.
       */
      tipsEarned: sql<string>`coalesce(sum(case when ${invoice.id} is not null then ${invoiceItem.tipAmount} else 0 end), 0)::numeric(12,2)::text`,
    })
    .from(staff)
    .leftJoin(invoiceItem, eq(invoiceItem.staffId, staff.id))
    // Every period/branch/status condition lives in the JOIN, not the WHERE.
    // A WHERE on invoice would drop the all-null row a staff member with no
    // sales produces - and those rows ARE the point of this query. Same shape
    // as the "never sold" reports in inventory.repo and reports.repo.
    .leftJoin(invoice, and(
      eq(invoice.id, invoiceItem.invoiceId),
      eq(invoice.franchiseId, ctx.franchiseId),
      opts.branchId ? eq(invoice.branchId, opts.branchId) : undefined,
      eq(invoice.status, 'completed'),
      gte(invoice.createdAt, from),
      lt(invoice.createdAt, to),
    ))
    .where(and(
      // Tenant scoping now hangs off staff, because staff is the driving
      // table. Dropping either half here would list another franchise's or
      // another branch's roster at zero.
      eq(staff.franchiseId, ctx.franchiseId),
      opts.branchId ? eq(staff.branchId, opts.branchId) : undefined,
      /**
       * Someone who has LEFT still appears for a month they earned in.
       *
       * Applies to soft-deleted rows as well as inactive ones: the work was
       * done and the commission is owed, so filtering them out would quietly
       * drop money off the payout sheet for anyone who resigned mid-month.
       * They stop appearing once they have a month with nothing in it.
       */
      or(
        and(isNull(staff.deletedAt), eq(staff.isActive, true)),
        isNotNull(invoice.id),
      ),
    ))
    .groupBy(staff.id, staff.name, staff.branchId)

  return rows.map((r) => ({
    staffId: r.staffId,
    staffName: r.staffName,
    branchId: r.branchId,
    serviceRevenue: r.serviceRevenue,
    productSales: r.productSales,
    commissionEarned: r.commissionEarned,
    clientsServed: Number(r.clientsServed ?? 0),
    tipsEarned: r.tipsEarned,
  }))
}

/** Frozen monthly rollup, for months that have already closed. */
export async function leaderboardStored(ctx: Ctx, opts: {
  branchId: string | null
  year: number
  month: number
}) {
  return db
    .select({
      // Read off staff, not the rollup: a staff member with no row that month
      // still has to come back with an id, or the Staff role's own-row filter
      // in the service layer matches nothing.
      staffId: staff.id,
      staffName: staff.name,
      branchId: staff.branchId,
      serviceRevenue: sql<string>`coalesce(${staffPerformance.serviceRevenue}, 0)::numeric(12,2)::text`,
      productSales: sql<string>`coalesce(${staffPerformance.productSales}, 0)::numeric(12,2)::text`,
      commissionEarned: sql<string>`coalesce(${staffPerformance.commissionEarned}, 0)::numeric(12,2)::text`,
      clientsServed: sql<number>`coalesce(${staffPerformance.clientsServed}, 0)::int`,
      tipsEarned: sql<string>`coalesce(${staffPerformance.tipsEarned}, 0)::numeric(12,2)::text`,
      rank: staffPerformance.rank,
    })
    .from(staff)
    // The rollup only ever writes rows for staff who sold something, so the
    // period match belongs in the JOIN. In the WHERE it would throw away
    // everyone who was on the roster and billed nothing.
    .leftJoin(staffPerformance, and(
      eq(staffPerformance.staffId, staff.id),
      eq(staffPerformance.year, opts.year),
      eq(staffPerformance.month, opts.month),
      opts.branchId ? eq(staffPerformance.branchId, opts.branchId) : undefined,
    ))
    .where(and(
      eq(staff.franchiseId, ctx.franchiseId),
      opts.branchId ? eq(staff.branchId, opts.branchId) : undefined,
      // Same rule as the live query: a departed person still appears for a
      // month they earned in, because that commission is payable.
      or(
        and(isNull(staff.deletedAt), eq(staff.isActive, true)),
        isNotNull(staffPerformance.id),
      ),
    ))
    .orderBy(asc(staffPerformance.rank), asc(staff.name))
}

/**
 * Everything one staff member has performed, per service: how many times, and
 * what it brought in.
 *
 * REVENUE HERE IS A PERFORMANCE FIGURE, and it is the same one the leaderboard
 * and the Staff payout row use - membership allowances added back at full
 * price. A stylist who cut a member's hair under their free-haircut benefit did
 * the same work as for a walk-in; reporting that service at 0.00 would say they
 * had done it for nothing, in the one place an owner goes to see what somebody
 * is worth. Reports keeps the net figure. See CLAUDE.md.
 *
 * Named from the CATALOGUE where the service still exists, falling back to the
 * snapshot on the line. Grouping on the snapshot alone would split one service
 * into two rows the day it was renamed, and neither would be the whole story.
 *
 * `from`/`to` are optional and absent means ALL TIME - "what has this person
 * done since they started" is the question the page is really asking, and a
 * month is a narrowing of it.
 */
export async function servicesPerformed(ctx: Ctx, staffId: string, opts: {
  branchId: string | null
  from?: Date
  to?: Date
}) {
  const rows = await db
    .select({
      itemType: invoiceItem.itemType,
      serviceId: invoiceItem.serviceId,
      name: sql<string>`coalesce(${service.name}, ${invoiceItem.name})`,
      times: sql<number>`coalesce(sum(${invoiceItem.quantity}), 0)::int`,
      bills: sql<number>`count(distinct ${invoiceItem.invoiceId})::int`,
      revenue: sql<string>`coalesce(sum(case when ${invoiceItem.itemType} = 'product' then ${invoiceItem.lineTotal} else ${invoiceItem.lineTotal} + ${invoiceItem.benefitAmount} end), 0)::numeric(12,2)::text`,
      commission: sql<string>`coalesce(sum(${invoiceItem.commissionAmount}), 0)::numeric(12,2)::text`,
      tips: sql<string>`coalesce(sum(${invoiceItem.tipAmount}), 0)::numeric(12,2)::text`,
      lastPerformedAt: sql<Date>`max(${invoice.createdAt})`,
    })
    .from(invoiceItem)
    .innerJoin(invoice, eq(invoice.id, invoiceItem.invoiceId))
    .leftJoin(service, eq(service.id, invoiceItem.serviceId))
    .where(and(
      eq(invoiceItem.staffId, staffId),
      // Tenant scoping hangs off the invoice, which is the row that carries
      // the franchise and branch. Dropping either half would read another
      // salon's lines through a staff id.
      eq(invoice.franchiseId, ctx.franchiseId),
      opts.branchId ? eq(invoice.branchId, opts.branchId) : undefined,
      // A voided bill is work that was cancelled. Counting it would credit
      // somebody for a service the customer never received and never paid for.
      eq(invoice.status, 'completed'),
      opts.from ? gte(invoice.createdAt, opts.from) : undefined,
      opts.to ? lt(invoice.createdAt, opts.to) : undefined,
    ))
    .groupBy(
      invoiceItem.itemType,
      invoiceItem.serviceId,
      sql`coalesce(${service.name}, ${invoiceItem.name})`,
    )

  return rows.map((r) => ({
    itemType: r.itemType,
    serviceId: r.serviceId,
    name: r.name,
    times: Number(r.times ?? 0),
    bills: Number(r.bills ?? 0),
    revenue: r.revenue,
    commission: r.commission,
    tips: r.tips,
    lastPerformedAt: r.lastPerformedAt,
  }))
}

/** True once the 1st-of-month job has written rows for that period. */
export async function hasStoredMonth(ctx: Ctx, year: number, month: number) {
  const rows = await db
    .select({ id: staffPerformance.id })
    .from(staffPerformance)
    .innerJoin(staff, eq(staff.id, staffPerformance.staffId))
    .where(and(
      eq(staff.franchiseId, ctx.franchiseId),
      eq(staffPerformance.year, year),
      eq(staffPerformance.month, month),
    ))
    .limit(1)
  return rows.length > 0
}

/** Today's numbers for one branch - the receptionist home and owner dashboard. */
export async function todaySummary(ctx: Ctx, branchId: string, since: Date) {
  const rows = await db
    .select({
      bills: countDistinct(invoice.id),
      revenue: sum(invoice.totalAmount),
    })
    .from(invoice)
    .where(and(
      eq(invoice.franchiseId, ctx.franchiseId),
      eq(invoice.branchId, branchId),
      eq(invoice.status, 'completed'),
      gte(invoice.createdAt, since),
    ))

  return {
    bills: Number(rows[0]?.bills ?? 0),
    revenue: rows[0]?.revenue ?? '0.00',
  }
}

export async function recentInvoices(ctx: Ctx, branchId: string, since: Date, limit = 25) {
  return db
    .select({
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      totalAmount: invoice.totalAmount,
      paymentMethod: invoice.paymentMethod,
      createdAt: invoice.createdAt,
    })
    .from(invoice)
    .where(and(
      eq(invoice.franchiseId, ctx.franchiseId),
      eq(invoice.branchId, branchId),
      eq(invoice.status, 'completed'),
      gte(invoice.createdAt, since),
    ))
    .orderBy(desc(invoice.createdAt))
    .limit(limit)
}
