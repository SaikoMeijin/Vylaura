import type { Ctx } from '../../lib/context.js'
import { resolveBranchScope } from '../../lib/context.js'
import { businessRule, notFound } from '../../lib/errors.js'
import { normalizePhone } from '../../lib/phone.js'
import { toPaise } from '../../lib/money.js'
import { addDaysLocal, currentMonth, localDayStart, monthRange } from '../../lib/period.js'
import * as repo from './staff.repo.js'
import type {
  LeaderboardQuery, ListStaffQuery, StaffServicesQuery,
} from './staff.schema.js'

/**
 * One month of takings per staff member, keyed by staff id.
 *
 * THE SAME code path the leaderboard serves, on purpose. The commission an
 * owner reads off the Staff page is the commission they actually pay out, and
 * it has to equal the leaderboard's to the paisa - a second query computing it
 * would drift the first time either was touched.
 *
 * It also inherits the frozen-rollup rule for free: a closed month is read
 * from staff_performance, so a backdated void can never quietly change what
 * has already been handed over.
 */
async function performanceFor(ctx: Ctx, opts: {
  branchId: string | null
  year: number
  month: number
}, now = new Date()) {
  /**
   * THE CURRENT MONTH IS ALWAYS COMPUTED LIVE.
   *
   * The frozen rollup exists so a closed month cannot be moved by a backdated
   * void - it is not a cache. Reading it for a month still in progress meant
   * the board stopped moving the moment any rollup row existed for it, and
   * every bill rung up afterwards vanished from both the leaderboard and the
   * Staff payout page while the dashboard carried on updating.
   *
   * hasStoredMonth on its own could never catch that: it answers "is there a
   * row", not "has this month finished".
   */
  const current = currentMonth(now)
  const isClosed =
    opts.year < current.year ||
    (opts.year === current.year && opts.month < current.month)

  const stored = isClosed && (await repo.hasStoredMonth(ctx, opts.year, opts.month))
  const rows = stored
    ? await repo.leaderboardStored(ctx, opts)
    : await repo.leaderboardLive(ctx, opts)

  return rows.map((r) => ({
    ...r,
    totalRevenue: (
      (toPaise(String(r.serviceRevenue)) + toPaise(String(r.productSales))) / 100
    ).toFixed(2),
  }))
}

/**
 * The roster, each person carrying what they brought in and what they are owed
 * for the requested month - that is the end-of-month payout run.
 *
 * Someone with no sales still comes back, at zero. They are on the roster and
 * an owner counting heads against a payout sheet needs to see them.
 */
export async function list(ctx: Ctx, query: ListStaffQuery) {
  const branchId = resolveBranchScope(ctx, query.branchId)

  const [rows, performance] = await Promise.all([
    repo.list(ctx, branchId, query.includeInactive),
    performanceFor(ctx, { branchId, year: query.year, month: query.month }),
  ])

  const byStaff = new Map(performance.map((p) => [p.staffId, p]))
  const onRoster = new Set(rows.map((r) => r.id))

  const roster = rows.map((r) => {
    const earned = byStaff.get(r.id)
    return {
      ...r,
      hasLogin: r.userId !== null,
      userId: undefined,
      serviceRevenue: earned?.serviceRevenue ?? '0.00',
      productSales: earned?.productSales ?? '0.00',
      totalRevenue: earned?.totalRevenue ?? '0.00',
      clientsServed: earned?.clientsServed ?? 0,
      commissionEarned: earned?.commissionEarned ?? '0.00',
      // What they took home in tips. Shown beside commission, never added to
      // it - the salon pays commission, the customer paid the tip.
      tipsEarned: earned?.tipsEarned ?? '0.00',
    }
  })

  /**
   * Anyone who EARNED in this month but is no longer on the roster.
   *
   * Someone removed mid-month has already done the work, and the owner still
   * owes them for it. Leaving them out understates the payout total by exactly
   * the amount most likely to be disputed.
   *
   * Shown only when inactive staff are asked for, so the toggle means what it
   * says - appending them unconditionally left a leaver on screen with the box
   * unticked and no way to hide them. Ticking the box is how an owner sees the
   * complete payout run.
   */
  const departed = !query.includeInactive ? [] : performance
    .filter((p) => !onRoster.has(p.staffId) && toPaise(p.totalRevenue) > 0)
    .map((p) => ({
      id: p.staffId,
      name: p.staffName,
      phone: null,
      branchId: p.branchId,
      branchName: null,
      commissionRate: '0.00',
      isActive: false,
      hasLogin: false,
      userId: undefined,
      serviceRevenue: p.serviceRevenue,
      productSales: p.productSales,
      totalRevenue: p.totalRevenue,
      clientsServed: p.clientsServed,
      commissionEarned: p.commissionEarned,
      tipsEarned: p.tipsEarned,
    }))

  return [...roster, ...departed]
}

/** Slim list for the billing screen's staff selector. */
export async function active(ctx: Ctx, branchIdParam?: string) {
  const branchId = resolveBranchScope(ctx, branchIdParam)
  const rows = await repo.list(ctx, branchId, false)
  return rows.map((r) => ({ id: r.id, name: r.name }))
}

export async function create(ctx: Ctx, input: {
  name: string; phone?: string | null; commissionRate?: string; branchId?: string
}) {
  const branchId = resolveBranchScope(ctx, input.branchId)
  if (!branchId) throw businessRule('Choose a branch for this staff member.')

  return repo.create(ctx, {
    branchId,
    name: input.name,
    phone: input.phone ? normalizePhone(input.phone) : null,
    commissionRate: input.commissionRate,
  })
}

export async function update(ctx: Ctx, id: string, patch: Record<string, unknown>) {
  const next = { ...patch }
  if (typeof patch.phone === 'string') next.phone = normalizePhone(patch.phone)

  const row = await repo.update(ctx, id, next)
  if (!row) throw notFound('Staff member')
  return row
}

export async function remove(ctx: Ctx, id: string) {
  const row = await repo.softDelete(ctx, id)
  if (!row) throw notFound('Staff member')
  return { id: row.id }
}

/**
 * What one staff member has actually done: every service, how many times, and
 * what it brought in.
 *
 * ALL TIME BY DEFAULT. "What has Ramesh done" is a question about a career,
 * not a month, and the roster row above already answers the monthly version.
 * Passing year+month narrows it - both or neither, so a half-specified period
 * can never quietly mean something else.
 *
 * The staff member is resolved through the ctx-scoped repo FIRST. Without that
 * lookup this would answer for any staff id in the database, since the id
 * arrives in the URL and the invoice scoping alone would simply return an
 * empty list rather than a 404 - which tells the caller the row exists
 * somewhere.
 */
export async function servicesPerformed(
  ctx: Ctx,
  staffId: string,
  query: StaffServicesQuery,
) {
  const person = await repo.findById(ctx, staffId)
  if (!person) throw notFound('Staff member')

  const branchId = resolveBranchScope(ctx, query.branchId)

  /*
   * A single DAY wins over a month, so a picker can narrow without having to
   * clear the month first. Half-open [start of that day, start of the next),
   * in salon time - the same shape the invoice register uses, and the reason
   * "Tuesday" means the whole of Tuesday rather than up to 05:30 on it.
   */
  const period = query.date
    ? { from: localDayStart(query.date), to: localDayStart(addDaysLocal(query.date, 1)) }
    : query.year && query.month
      ? monthRange(query.year, query.month)
      : null

  const rows = await repo.servicesPerformed(ctx, staffId, {
    branchId,
    from: period?.from,
    to: period?.to,
  })

  // Biggest earner first - that is what the page is read for. Name breaks the
  // tie so two services worth the same do not swap places between requests.
  rows.sort((a, b) =>
    toPaise(b.revenue) - toPaise(a.revenue) || a.name.localeCompare(b.name),
  )

  const totals = rows.reduce(
    (acc, r) => ({
      services: acc.services + 1,
      times: acc.times + r.times,
      revenue: acc.revenue + toPaise(r.revenue),
      commission: acc.commission + toPaise(r.commission),
      tips: acc.tips + toPaise(r.tips),
    }),
    { services: 0, times: 0, revenue: 0, commission: 0, tips: 0 },
  )

  return {
    staff: { id: person.id, name: person.name },
    /**
     * What the answer actually covers, echoed back so the screen can label
     * itself without re-deriving what it asked for.
     */
    period: query.date
      ? { date: query.date }
      : period
        ? { year: query.year!, month: query.month! }
        : null,
    rows,
    totals: {
      services: totals.services,
      times: totals.times,
      revenue: (totals.revenue / 100).toFixed(2),
      commission: (totals.commission / 100).toFixed(2),
      tips: (totals.tips / 100).toFixed(2),
    },
  }
}

/**
 * Leaderboard, ranked on service revenue + product sales combined.
 *
 * The current month is computed live from invoice lines; a month that has
 * already closed comes from the frozen staff_performance rollup, so a
 * backdated void can never quietly change commission that was already paid.
 */
export async function leaderboard(ctx: Ctx, query: LeaderboardQuery) {
  const branchId = resolveBranchScope(ctx, query.branchId)

  const ranked = (await performanceFor(ctx, {
    branchId, year: query.year, month: query.month,
  }))
    // Name breaks the tie, so the staff who billed nothing this month sit in a
    // stable, readable order instead of shuffling between requests.
    .sort((a, b) =>
      toPaise(b.totalRevenue) - toPaise(a.totalRevenue) ||
      a.staffName.localeCompare(b.staffName),
    )
    .map((r, i) => ({ ...r, rank: i + 1 }))

  // A Staff member sees only their own row - the access matrix grants them
  // leaderboard.view_own, not the whole board.
  if (ctx.role === 'staff') {
    return ranked.filter((r) => r.staffId === ctx.staffId)
  }
  return ranked
}
