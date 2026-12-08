import { and, eq, gte, isNotNull, isNull, lt, lte, sql } from 'drizzle-orm'
import { db } from '../db/client.js'
import {
  appUser, branch, customer, inventoryItem, invoice, invoiceItem, notification,
  product, staff, staffPerformance,
} from '../db/schema/index.js'
import { logger } from '../lib/logger.js'
import { fromPaise, toPaise } from '../lib/money.js'
import { currentMonth, localDateParts, monthRange } from '../lib/period.js'
import { segment, inactiveCutoff, regularWindowStart } from '../modules/customer/segmentation.js'
import { expireOverdue } from '../modules/membership/membership.service.js'

/**
 * Job handlers.
 *
 * These run without a request, so there is no Ctx and no tenant to scope to -
 * they deliberately operate across every franchise. That makes them the one
 * place in the codebase where the repo-layer rule does not apply, and the one
 * place to be most careful: every query below is either franchise-agnostic by
 * design (nightly maintenance) or explicitly grouped by franchise.
 *
 * NO CORRELATED SUBQUERIES IN `sql` TEMPLATES. Drizzle renders a column inside
 * a template UNQUALIFIED - `${invoice.customerId} = ${customer.id}` came out as
 * `where "customer_id" = "id"`, and both names then resolved against the
 * subquery's own table. It compared invoice.customer_id to invoice.id, matched
 * nothing, and returned 0 for every customer without ever erroring. Nobody was
 * promoted to Regular by this job for as long as it existed.
 *
 * Aggregate with a grouped query and join it up in JS instead, as below. It is
 * also one round trip rather than two per customer.
 */

// ------------------------------------------------- customer re-categorisation

/**
 * Recomputes category and isActive for every customer, nightly.
 *
 * Billing already re-segments the one customer it touched, so this is the
 * backstop that catches the passage of time - someone who has simply not come
 * back for three months, with no event to trigger a recalculation.
 */
export async function recategoriseCustomers(now = new Date()) {
  const cutoff = inactiveCutoff(now)

  const [rows, recentByCustomer] = await Promise.all([
    db
      .select({
        id: customer.id,
        totalVisits: customer.totalVisits,
        lastVisitAt: customer.lastVisitAt,
        category: customer.category,
        isActive: customer.isActive,
      })
      .from(customer)
      .where(isNull(customer.deletedAt)),
    recentVisitsByCustomer(now),
  ])

  let changed = 0

  for (const row of rows) {
    const next = segment({
      totalVisits: row.totalVisits,
      recentVisits: recentByCustomer.get(row.id) ?? 0,
      lastVisitAt: row.lastVisitAt,
      // No longer affects the category - membership standing is its own axis.
      hasActiveMembership: false,
    }, now)

    if (next.category === row.category && next.isActive === row.isActive) continue

    await db.update(customer)
      .set({ ...next, updatedAt: now })
      .where(eq(customer.id, row.id))
    changed += 1
  }

  logger.info({ scanned: rows.length, changed, cutoff }, 'customers re-categorised')
  return { scanned: rows.length, changed }
}

/**
 * Completed visits per customer inside the "regular" window, in one query.
 *
 * Grouped and joined in JS rather than correlated per row - see the note at the
 * top of this file for what the correlated version silently did instead.
 */
async function recentVisitsByCustomer(now: Date): Promise<Map<string, number>> {
  const rows = await db
    .select({ customerId: invoice.customerId, n: sql<number>`count(*)::int` })
    .from(invoice)
    .where(and(
      eq(invoice.status, 'completed'),
      gte(invoice.createdAt, regularWindowStart(now)),
      isNotNull(invoice.customerId),
    ))
    .groupBy(invoice.customerId)

  return new Map(
    rows
      .filter((r): r is { customerId: string; n: number } => r.customerId !== null)
      .map((r) => [r.customerId, Number(r.n)]),
  )
}

// ------------------------------------------------------- membership expiry

export async function expireMemberships(now = new Date()) {
  const expired = await expireOverdue(now)
  if (expired.length === 0) {
    logger.info({ expired: 0 }, 'memberships expired')
    return { expired: 0 }
  }

  /**
   * Re-segment whoever just lapsed.
   *
   * The category no longer depends on membership, but the customer list groups
   * these people as "past members" and their Regular/New standing should still
   * reflect reality on the morning the membership runs out.
   */
  const recentByCustomer = await recentVisitsByCustomer(now)

  for (const row of expired) {
    const counts = await db
      .select({
        totalVisits: customer.totalVisits,
        lastVisitAt: customer.lastVisitAt,
      })
      .from(customer)
      .where(eq(customer.id, row.customerId))
      .limit(1)

    const c = counts[0]
    if (!c) continue

    await db.update(customer)
      .set({
        ...segment({
          totalVisits: c.totalVisits,
          recentVisits: recentByCustomer.get(row.customerId) ?? 0,
          lastVisitAt: c.lastVisitAt,
          hasActiveMembership: false,
        }, now),
        updatedAt: now,
      })
      .where(eq(customer.id, row.customerId))
  }

  logger.info({ expired: expired.length }, 'memberships expired')
  return { expired: expired.length }
}

// --------------------------------------------------- monthly leaderboard

/**
 * Freezes the previous month's staff numbers into staff_performance.
 *
 * Once written, these rows are what the leaderboard serves for that month -
 * so a backdated void can never quietly change commission that has already
 * been paid out. Voided invoices are excluded at calculation time.
 */
export async function calculateLeaderboard(input?: { year: number; month: number }, now = new Date()) {
  const period = input ?? previousMonth(now)

  /**
   * NEVER freeze a month that is still running.
   *
   * These rows become authoritative the moment they exist - the leaderboard
   * and the Staff payout page read them instead of the invoice lines, so a
   * rollup written mid-month pins both screens to a partial total and every
   * bill rung up afterwards silently stops counting. That is exactly what
   * happened once: one row, one client, while the branch went on billing.
   *
   * Re-running for a closed month is fine and idempotent - the upsert below
   * recomputes it - so this only refuses the case that can do damage.
   */
  const current = currentMonth(now)
  const isOpen =
    period.year > current.year ||
    (period.year === current.year && period.month >= current.month)

  if (isOpen) {
    logger.warn(
      { period },
      'refusing to freeze a month that has not closed yet - the leaderboard stays live until it does',
    )
    return { period, written: 0 }
  }

  const { from, to } = monthRange(period.year, period.month)

  const rows = await db
    .select({
      staffId: staff.id,
      branchId: staff.branchId,
      // Membership allowances are added back, exactly as the live leaderboard
      // does it - the frozen month and the open month have to agree, or a
      // board would visibly change the day it closed. See staff.repo.ts.
      serviceRevenue: sql<string>`coalesce(sum(case when ${invoiceItem.itemType} <> 'product' then ${invoiceItem.lineTotal} + ${invoiceItem.benefitAmount} else 0 end), 0)::text`,
      productSales: sql<string>`coalesce(sum(case when ${invoiceItem.itemType} = 'product' then ${invoiceItem.lineTotal} else 0 end), 0)::text`,
      commissionEarned: sql<string>`coalesce(sum(${invoiceItem.commissionAmount}), 0)::text`,
      clientsServed: sql<number>`count(distinct ${invoiceItem.invoiceId})::int`,
      // Frozen with everything else so a closed month keeps showing the tips
      // figure the live query gave while it was open. Never in the ranking.
      tipsEarned: sql<string>`coalesce(sum(${invoiceItem.tipAmount}), 0)::text`,
    })
    .from(invoiceItem)
    .innerJoin(invoice, eq(invoice.id, invoiceItem.invoiceId))
    .innerJoin(staff, eq(staff.id, invoiceItem.staffId))
    .where(and(
      eq(invoice.status, 'completed'),
      gte(invoice.createdAt, from),
      lt(invoice.createdAt, to),
      // Deliberately NOT filtering on staff.deletedAt. This records what was
      // earned, and somebody who resigned in the middle of the month still
      // earned it - excluding them silently drops their commission off the
      // frozen payout sheet for that month, permanently. The join is on
      // invoice_item.staff_id, so only people with lines appear anyway.
    ))
    .groupBy(staff.id, staff.branchId)

  // Rank within each branch, on service revenue + product sales combined.
  const byBranch = new Map<string, typeof rows>()
  for (const r of rows) {
    const list = byBranch.get(r.branchId) ?? []
    list.push(r)
    byBranch.set(r.branchId, list)
  }

  let written = 0

  for (const [, list] of byBranch) {
    list.sort((a, b) =>
      (toPaise(b.serviceRevenue) + toPaise(b.productSales)) -
      (toPaise(a.serviceRevenue) + toPaise(a.productSales)),
    )

    for (const [index, r] of list.entries()) {
      await db.insert(staffPerformance).values({
        staffId: r.staffId,
        branchId: r.branchId,
        year: period.year,
        month: period.month,
        serviceRevenue: r.serviceRevenue,
        productSales: r.productSales,
        commissionEarned: r.commissionEarned,
        clientsServed: Number(r.clientsServed),
        tipsEarned: r.tipsEarned,
        rank: index + 1,
      }).onConflictDoUpdate({
        target: [staffPerformance.staffId, staffPerformance.year, staffPerformance.month],
        set: {
          serviceRevenue: r.serviceRevenue,
          productSales: r.productSales,
          commissionEarned: r.commissionEarned,
          clientsServed: Number(r.clientsServed),
          tipsEarned: r.tipsEarned,
          rank: index + 1,
          updatedAt: new Date(),
        },
      })
      written += 1
    }
  }

  logger.info({ period, written }, 'leaderboard frozen')
  return { period, written }
}

function previousMonth(now: Date) {
  const { year, month } = localDateParts(now)
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 }
}

// ------------------------------------------------------- low stock alerts

/**
 * Notifies owners about anything at or below its minimum level.
 *
 * Deliberately idempotent per product per day: re-running does not spam an
 * owner with the same shampoo six times.
 */
export async function lowStockAlert(input?: { branchId?: string }, now = new Date()) {
  const low = await db
    .select({
      branchId: inventoryItem.branchId,
      branchName: branch.name,
      franchiseId: branch.franchiseId,
      productId: product.id,
      productName: product.name,
      currentStock: inventoryItem.currentStock,
      minStockLevel: inventoryItem.minStockLevel,
    })
    .from(inventoryItem)
    .innerJoin(product, eq(product.id, inventoryItem.productId))
    .innerJoin(branch, eq(branch.id, inventoryItem.branchId))
    .where(and(
      input?.branchId ? eq(inventoryItem.branchId, input.branchId) : undefined,
      eq(product.isActive, true),
      isNull(product.deletedAt),
      lte(inventoryItem.currentStock, inventoryItem.minStockLevel),
    ))

  if (low.length === 0) return { alerts: 0 }

  const { year, month, day } = localDateParts(now)
  const dayKey = `${year}-${month}-${day}`
  let created = 0

  for (const item of low) {
    const recipients = await db
      .select({ id: appUser.id })
      .from(appUser)
      .where(and(
        eq(appUser.franchiseId, item.franchiseId),
        eq(appUser.isActive, true),
        isNull(appUser.deletedAt),
        sql`(${appUser.role} = 'super_owner' or ${appUser.branchId} = ${item.branchId})`,
        sql`${appUser.role} in ('super_owner', 'owner')`,
      ))

    for (const user of recipients) {
      const title = `Low stock: ${item.productName}`
      const already = await db
        .select({ id: notification.id })
        .from(notification)
        .where(and(
          eq(notification.userId, user.id),
          eq(notification.title, title),
          sql`(${notification.createdAt} at time zone 'Asia/Kolkata')::date = ${`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`}::date`,
        ))
        .limit(1)

      if (already[0]) continue

      await db.insert(notification).values({
        userId: user.id,
        branchId: item.branchId,
        type: 'low_stock',
        title,
        message: `${item.productName} is down to ${item.currentStock} at ${item.branchName} (minimum ${item.minStockLevel}).`,
      })
      created += 1
    }
  }

  logger.info({ lowProducts: low.length, notifications: created, dayKey }, 'low stock alerts')
  return { alerts: created }
}

// ------------------------------------------------------ monthly reports

/**
 * Placeholder until the Reports module lands. Kept as a registered job so the
 * schedule and the plumbing are proven now rather than discovered broken on
 * the 1st of a month.
 */
export async function generateMonthlyReports(input?: { year: number; month: number }, now = new Date()) {
  const period = input ?? previousMonth(now)
  logger.info({ period }, 'monthly report generation queued (reports module pending)')
  return { period, generated: 0 }
}

// ------------------------------------------- summary used by the smoke test

export async function pendingLowStockCount() {
  const rows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(inventoryItem)
    .innerJoin(product, eq(product.id, inventoryItem.productId))
    .where(and(
      eq(product.isActive, true),
      isNull(product.deletedAt),
      lte(inventoryItem.currentStock, inventoryItem.minStockLevel),
    ))
  return Number(rows[0]?.n ?? 0)
}

export { fromPaise }
