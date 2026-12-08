import type { Ctx } from '../../lib/context.js'
import { resolveBranchScope } from '../../lib/context.js'
import { businessRule } from '../../lib/errors.js'
import { fromPaise, toPaise } from '../../lib/money.js'
import {
  addDaysLocal, currentMonth, localDayStart, monthRange, startOfDay,
  startOfMonth, startOfNextMonth, todayLocal,
} from '../../lib/period.js'
import type { BranchSettings } from '../../db/schema/core.js'
import * as repo from './dashboard.repo.js'

/** Falls back when a branch has no goal configured yet. */
const DEFAULT_MONTHLY_GOAL = 600_000

export type GoalStatus = 'red' | 'amber' | 'green' | 'gold'

/**
 * Colour bands from the spec: red under 30%, amber 30-70, green 70-100, gold
 * once the branch is past its target. The band is computed here rather than in
 * the frontend so every screen - owner dashboard, franchise overview, a future
 * mobile app - agrees on when a branch is in trouble.
 */
export function goalStatus(percent: number): GoalStatus {
  if (percent >= 100) return 'gold'
  if (percent >= 70) return 'green'
  if (percent >= 30) return 'amber'
  return 'red'
}

export function buildGoal(revenue: string, target: number) {
  const currentPaise = toPaise(revenue)
  const targetPaise = target * 100
  const percent = targetPaise === 0
    ? 0
    : Math.round((currentPaise / targetPaise) * 1000) / 10 // one decimal

  return {
    target: fromPaise(targetPaise),
    current: fromPaise(currentPaise),
    percent,
    status: goalStatus(percent),
  }
}

function goalFor(settings: unknown): number {
  const s = settings as BranchSettings | null
  return s?.monthlyRevenueGoal ?? DEFAULT_MONTHLY_GOAL
}

function averageBill(revenue: string, bills: number): string {
  return bills === 0 ? '0.00' : fromPaise(Math.round(toPaise(revenue) / bills))
}

// ------------------------------------------------------------ owner dashboard

export async function owner(ctx: Ctx, branchIdParam?: string, now = new Date()) {
  const branchId = resolveBranchScope(ctx, branchIdParam)
  if (!branchId) {
    throw businessRule('Choose a branch to see its dashboard.')
  }

  const monthStart = startOfMonth(now)
  const monthEnd = startOfNextMonth(now)
  const dayStart = startOfDay(now)

  const branches = await repo.branchesWithGoals(ctx)
  const thisBranch = branches.find((b) => b.id === branchId)
  if (!thisBranch) throw businessRule('That branch no longer exists.')

  const [month, today, trend, top, newCustomers, staffCount] = await Promise.all([
    repo.revenueBetween(ctx, branchId, monthStart, monthEnd),
    repo.revenueBetween(ctx, branchId, dayStart, monthEnd),
    repo.dailyRevenue(ctx, branchId, monthStart, monthEnd),
    repo.topServices(ctx, branchId, monthStart, monthEnd),
    repo.newCustomers(ctx, monthStart, monthEnd),
    repo.staffCount(ctx, branchId),
  ])

  return {
    branch: { id: thisBranch.id, name: thisBranch.name, code: thisBranch.code },
    goal: buildGoal(month.revenue, goalFor(thisBranch.settings)),
    kpis: {
      revenueToday: today.revenue,
      billsToday: today.bills,
      revenueThisMonth: month.revenue,
      billsThisMonth: month.bills,
      newCustomersThisMonth: newCustomers,
      avgBillValue: averageBill(month.revenue, month.bills),
      activeStaff: staffCount,
    },
    revenueTrend: trend,
    topServices: top.map((t) => ({
      name: t.name, count: Number(t.count), revenue: t.revenue ?? '0.00',
    })),
  }
}

// ------------------------------------------------------ super owner dashboard

export async function superOwner(ctx: Ctx, now = new Date()) {
  const monthStart = startOfMonth(now)
  const monthEnd = startOfNextMonth(now)

  const [branches, byBranch, trend, top, customers, staffTotal, newCustomers] =
    await Promise.all([
      repo.branchesWithGoals(ctx),
      repo.revenueByBranch(ctx, monthStart, monthEnd),
      repo.dailyRevenue(ctx, null, monthStart, monthEnd),
      repo.topServices(ctx, null, monthStart, monthEnd),
      repo.customerTotals(ctx),
      repo.staffCount(ctx, null),
      repo.newCustomers(ctx, monthStart, monthEnd),
    ])

  const rows = branches.map((b) => {
    const stats = byBranch.get(b.id) ?? { revenue: '0.00', bills: 0 }
    return {
      branchId: b.id,
      name: b.name,
      code: b.code,
      bills: stats.bills,
      goal: buildGoal(stats.revenue, goalFor(b.settings)),
    }
  })

  // Lowest percentage first: the branch that needs attention should be the one
  // at the top of the screen, not buried under the branches that are fine.
  rows.sort((a, b) => a.goal.percent - b.goal.percent)

  const franchiseRevenuePaise = rows.reduce((sum, r) => sum + toPaise(r.goal.current), 0)
  const franchiseBills = rows.reduce((sum, r) => sum + r.bills, 0)
  const franchiseRevenue = fromPaise(franchiseRevenuePaise)

  const best = [...rows].sort((a, b) => b.goal.percent - a.goal.percent)[0] ?? null

  return {
    branches: rows,
    kpis: {
      franchiseRevenue,
      totalBranches: branches.length,
      totalCustomers: customers,
      newCustomersThisMonth: newCustomers,
      totalStaff: staffTotal,
      avgBillValue: averageBill(franchiseRevenue, franchiseBills),
      branchesNeedingAttention: rows.filter((r) => r.goal.status === 'red').length,
    },
    topBranch: best ? { code: best.code, name: best.name, percent: best.goal.percent } : null,
    revenueTrend: trend,
    topServices: top.map((t) => ({
      name: t.name, count: Number(t.count), revenue: t.revenue ?? '0.00',
    })),
  }
}

// ----------------------------------------------------- receptionist dashboard

/** No revenue goal, no analytics - just today's counter, per the access matrix. */
export async function receptionist(ctx: Ctx, branchIdParam?: string, now = new Date()) {
  const branchId = resolveBranchScope(ctx, branchIdParam)
  if (!branchId) throw businessRule('Choose a branch.')

  const dayStart = startOfDay(now)
  const dayEnd = startOfNextMonth(now)

  const [today, bills] = await Promise.all([
    repo.revenueBetween(ctx, branchId, dayStart, dayEnd),
    repo.todaysBills(ctx, branchId, dayStart),
  ])

  return {
    today: {
      bills: today.bills,
      revenue: today.revenue,
      avgBillValue: averageBill(today.revenue, today.bills),
    },
    recentBills: bills.map((b) => ({
      id: b.id,
      invoiceNumber: b.invoiceNumber,
      customerName: b.customerName ?? 'Walk-in',
      totalAmount: b.totalAmount,
      paymentMethod: b.paymentMethod,
      createdAt: b.createdAt,
      services: b.services ?? [],
      staffNames: b.staffNames ?? [],
    })),
  }
}

// ------------------------------------------------------- franchise comparison

/** Side-by-side branch comparison for any month. Super Owner only. */
export async function branchComparison(ctx: Ctx, query: { year?: number; month?: number }) {
  const period = query.year && query.month
    ? { year: query.year, month: query.month }
    : currentMonth()

  const { from, to } = monthRange(period.year, period.month)

  const [branches, byBranch] = await Promise.all([
    repo.branchesWithGoals(ctx),
    repo.revenueByBranch(ctx, from, to),
  ])

  const rows = branches.map((b) => {
    const stats = byBranch.get(b.id) ?? { revenue: '0.00', bills: 0 }
    return {
      branchId: b.id,
      name: b.name,
      code: b.code,
      revenue: stats.revenue,
      bills: stats.bills,
      avgBillValue: averageBill(stats.revenue, stats.bills),
      goal: buildGoal(stats.revenue, goalFor(b.settings)),
    }
  })

  rows.sort((a, b) => toPaise(b.revenue) - toPaise(a.revenue))

  return { period, branches: rows }
}

/**
 * How many people came in - today, and across the last week or month.
 *
 * A TRAILING window, not a calendar one. "This month" on the 2nd is two days
 * of bars and tells an owner nothing; the last 30 days always has the same
 * shape and answers "are we busier than we were".
 *
 * Days with no bills are FILLED IN AT ZERO. The query only returns days that
 * had something, and a graph that silently omits the quiet days draws a
 * straight busy line through a week the salon was empty - which is precisely
 * the week an owner needs to see.
 */
export async function footfall(ctx: Ctx, opts: {
  period: 'week' | 'month'
  branchId?: string
}, now = new Date()) {
  const branchId = resolveBranchScope(ctx, opts.branchId)

  const days = opts.period === 'week' ? 7 : 30
  const today = todayLocal(now)
  // Inclusive of today: go back days-1 and run to the start of tomorrow.
  const firstDay = addDaysLocal(today, -(days - 1))

  const rows = await repo.footfallByDay(
    ctx,
    branchId,
    localDayStart(firstDay),
    localDayStart(addDaysLocal(today, 1)),
  )

  const byDate = new Map(rows.map((r) => [r.date, r]))
  const series: { date: string; visits: number; customers: number; walkIns: number }[] = []

  for (let i = 0; i < days; i += 1) {
    const date = addDaysLocal(firstDay, i)
    const found = byDate.get(date)
    series.push({
      date,
      visits: found?.visits ?? 0,
      customers: found?.customers ?? 0,
      walkIns: found?.walkIns ?? 0,
    })
  }

  const totalVisits = series.reduce((n, d) => n + d.visits, 0)
  const busiest = series.reduce(
    (best, d) => (d.visits > best.visits ? d : best),
    series[0] ?? { date: today, visits: 0, customers: 0, walkIns: 0 },
  )

  return {
    period: opts.period,
    from: firstDay,
    to: today,
    /** The headline number: people in today, so far. */
    today: byDate.get(today)?.visits ?? 0,
    series,
    totals: {
      visits: totalVisits,
      walkIns: series.reduce((n, d) => n + d.walkIns, 0),
      /**
       * Rounded to one decimal. An average of "12.3 a day" is a figure an
       * owner can hold in their head; 12.285714 is not.
       */
      dailyAverage: (totalVisits / days).toFixed(1),
      busiestDate: busiest.visits > 0 ? busiest.date : null,
      busiestVisits: busiest.visits,
    },
  }
}
