import type { Ctx } from '../../lib/context.js'
import { resolveBranchScope } from '../../lib/context.js'
import { fromPaise, toPaise } from '../../lib/money.js'
import { currentMonth, monthRange } from '../../lib/period.js'
import type { BranchSettings } from '../../db/schema/core.js'
import type { MembershipTier } from '../../types/report-shared.js'
import * as repo from './reports.repo.js'
import * as inventory from '../inventory/inventory.service.js'

/**
 * Monthly reports. The date selector is locked to a month by design - the spec
 * asks for monthly reporting, and an arbitrary date range invites people to
 * compare periods of different lengths without noticing.
 *
 * EVERY REPORT ANSWERS A QUESTION SOMEBODY ACTUALLY ASKS.
 *
 * A figure on its own is not a report. "Revenue was Rs 3,40,000" tells an owner
 * nothing they can act on; "up 12% on last month, and Tuesday takes half what
 * Saturday does" tells them where to put an off-peak rule. So each report
 * carries three things: the numbers, a comparison that gives them scale, and a
 * short list of INSIGHTS naming what to do about it.
 *
 * Insights are derived here rather than in the client so the on-screen report,
 * the PDF and the spreadsheet cannot disagree about what the month meant.
 */

export type ReportKind =
  | 'executive'
  | 'revenue' | 'services' | 'staff' | 'customers' | 'inventory' | 'branches'
  | 'memberships' | 'franchise' | 'experience'

export type Period = { year: number; month: number }

/**
 * `good` - worth knowing, nothing to do.
 * `watch` - a trend that will cost money if it continues.
 * `action` - something specific the owner can change this week.
 */
export type InsightTone = 'good' | 'watch' | 'action'
export type Insight = { tone: InsightTone; title: string; detail: string }

function resolvePeriod(query: { year?: number; month?: number }): Period {
  return query.year && query.month
    ? { year: query.year, month: query.month }
    : currentMonth()
}

/** The month before, rolling the year over correctly. */
function previousPeriod(p: Period): Period {
  return p.month === 1
    ? { year: p.year - 1, month: 12 }
    : { year: p.year, month: p.month - 1 }
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

/** 0 = Sunday, matching Postgres extract(dow) and discount_rule.daysOfWeek. */
const WEEKDAYS = [
  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
]

export const periodLabel = (p: Period) => `${MONTHS[p.month - 1]} ${p.year}`

function average(total: string, n: number): string {
  return n === 0 ? '0.00' : fromPaise(Math.round(toPaise(total) / n))
}

/** Share of a whole, as a one-decimal string. "0.0" when the whole is zero. */
function share(part: string, whole: string): string {
  const w = toPaise(whole)
  return w === 0 ? '0.0' : ((toPaise(part) / w) * 100).toFixed(1)
}

/**
 * Movement against the previous month, as a signed one-decimal string.
 *
 * Null when there is nothing to compare against. A salon's first month would
 * otherwise report "+100%" growth, which is meaningless and reads as a real
 * result on a page an owner is scanning quickly.
 */
function changePercent(current: string, previous: string): string | null {
  const before = toPaise(previous)
  if (before === 0) return null
  return (((toPaise(current) - before) / before) * 100).toFixed(1)
}

/** The middle value, used to decide what "unusually popular" means. */
function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? (sorted[mid - 1]! + sorted[mid]!) / 2
    : sorted[mid]!
}

/**
 * Whole rupees, Indian grouping, for prose.
 *
 * Paise belong in a table, not in a sentence - "Rs 7,938.30" reads as a
 * calculation where "Rs 7,938" reads as a fact. Rounded rather than truncated
 * so the figure never reads lower than it was.
 */
const rupees = (amount: string) =>
  `Rs ${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(Number(amount))}`

// ------------------------------------------------------------------ revenue

export async function revenue(ctx: Ctx, query: { year?: number; month?: number; branchId?: string }) {
  const branchId = resolveBranchScope(ctx, query.branchId)
  const period = resolvePeriod(query)
  const { from, to } = monthRange(period.year, period.month)

  const previous = previousPeriod(period)
  const prevRange = monthRange(previous.year, previous.month)

  const [summary, split, daily, weekdays, prevSummary] = await Promise.all([
    repo.revenueSummary(ctx, branchId, from, to),
    repo.revenueByType(ctx, branchId, from, to),
    repo.dailyRevenue(ctx, branchId, from, to),
    repo.weekdayPattern(ctx, branchId, from, to),
    repo.revenueSummary(ctx, branchId, prevRange.from, prevRange.to),
  ])

  const best = [...daily].sort((a, b) => toPaise(b.revenue) - toPaise(a.revenue))[0] ?? null
  const avgBillValue = average(summary.revenue, summary.bills)
  const prevAvgBill = average(prevSummary.revenue, prevSummary.bills)

  const discountRate = share(summary.discounts, summary.subtotal)

  /** Per weekday, averaged over how many of that day the month actually held. */
  const byWeekday = weekdays.map((w) => ({
    day: w.day,
    dayName: WEEKDAYS[w.day] ?? String(w.day),
    revenue: w.revenue,
    bills: w.bills,
    occurrences: w.occurrences,
    avgPerDay: w.occurrences === 0
      ? '0.00'
      : fromPaise(Math.round(toPaise(w.revenue) / w.occurrences)),
  }))

  const ranked = [...byWeekday].sort(
    (a, b) => toPaise(b.avgPerDay) - toPaise(a.avgPerDay),
  )
  const busiest = ranked[0] ?? null
  const quietest = ranked.length > 1 ? ranked[ranked.length - 1]! : null

  const insights: Insight[] = []

  const revenueChange = changePercent(summary.revenue, prevSummary.revenue)
  if (revenueChange !== null) {
    const up = Number(revenueChange) >= 0
    insights.push({
      tone: up ? 'good' : 'watch',
      title: `Revenue is ${up ? 'up' : 'down'} ${Math.abs(Number(revenueChange))}% on ${periodLabel(previous)}`,
      detail: `${rupees(summary.revenue)} against ${rupees(prevSummary.revenue)}, across ${summary.bills} bills versus ${prevSummary.bills}.`,
    })
  }

  /*
   * The quiet day is the single most actionable line in this report: it is
   * exactly where an off-peak discount rule belongs. Only worth saying when
   * the gap is real, so it is gated at 25% below the best day.
   */
  if (busiest && quietest && toPaise(busiest.avgPerDay) > 0) {
    const gap = 100 - Number(share(quietest.avgPerDay, busiest.avgPerDay))
    if (gap >= 25) {
      insights.push({
        tone: 'action',
        title: `${quietest.dayName} takes ${gap.toFixed(0)}% less than ${busiest.dayName}`,
        detail: `${quietest.dayName} averages ${rupees(quietest.avgPerDay)} a day against ${rupees(busiest.avgPerDay)}. An off-peak rule on ${quietest.dayName} is the cheapest way to move work off the busy end of the week.`,
      })
    }
  }

  if (Number(discountRate) >= 15) {
    insights.push({
      tone: 'watch',
      title: `Discounting gave away ${discountRate}% of the menu price`,
      detail: `${rupees(summary.discounts)} came off ${rupees(summary.subtotal)} of billing. Worth checking which rule is doing it, and whether it is bringing in work that would not otherwise have come.`,
    })
  }

  const productShare = share(split.products, summary.revenue)
  if (toPaise(summary.revenue) > 0 && Number(productShare) < 5) {
    insights.push({
      tone: 'action',
      title: `Retail is only ${productShare}% of takings`,
      detail: `${rupees(split.products)} of product sales against ${rupees(summary.revenue)} total. Retail carries no stylist time, so it is the cheapest revenue in the salon to grow.`,
    })
  }

  if (toPaise(split.memberships) > 0) {
    insights.push({
      tone: 'good',
      title: `Memberships brought in ${rupees(split.memberships)}`,
      detail: `${rupees(split.benefitsGiven)} of service value was honoured against benefits on ${split.billsWithBenefit} bill${split.billsWithBenefit === 1 ? '' : 's'}. Fees are collected up front; the benefit is the cost of holding the customer.`,
    })
  }

  return {
    period,
    label: periodLabel(period),
    summary: {
      ...summary,
      avgBillValue,
      serviceRevenue: split.services,
      productRevenue: split.products,
      /** Plan fees. Kept apart from services - it bought no stylist time. */
      membershipRevenue: split.memberships,
      /** Service value honoured under a membership allowance. Not a discount. */
      benefitsGiven: split.benefitsGiven,
      billsWithBenefit: split.billsWithBenefit,
      /** What discounting cost this month, as a share of menu price. */
      discountRate,
      serviceShare: share(split.services, summary.revenue),
      productShare,
      membershipShare: share(split.memberships, summary.revenue),
      cashShare: share(summary.cash, summary.revenue),
      upiShare: share(summary.upi, summary.revenue),
      cardShare: share(summary.card, summary.revenue),
    },
    /** Scale for every figure above. Null changes mean there is no prior month. */
    comparison: {
      period: previous,
      label: periodLabel(previous),
      revenue: prevSummary.revenue,
      bills: prevSummary.bills,
      avgBillValue: prevAvgBill,
      revenueChange,
      billsChange: prevSummary.bills === 0
        ? null
        : (((summary.bills - prevSummary.bills) / prevSummary.bills) * 100).toFixed(1),
      avgBillChange: changePercent(avgBillValue, prevAvgBill),
    },
    daily,
    bestDay: best,
    byWeekday,
    busiestDay: busiest,
    quietestDay: quietest,
    insights,
  }
}

// ----------------------------------------------------------------- services

export async function services(ctx: Ctx, query: { year?: number; month?: number; branchId?: string }) {
  const branchId = resolveBranchScope(ctx, query.branchId)
  const period = resolvePeriod(query)
  const { from, to } = monthRange(period.year, period.month)

  const [rows, categories] = await Promise.all([
    repo.servicePerformance(ctx, branchId, from, to),
    repo.categoryPerformance(ctx, branchId, from, to),
  ])

  const serviceRevenue = fromPaise(
    rows.reduce((sum, r) => sum + toPaise(r.revenue), 0),
  )

  const withShare = rows.map((r) => ({
    ...r,
    share: share(r.revenue, serviceRevenue),
    /** Cash actually taken plus what a membership absorbed. */
    grossValue: fromPaise(toPaise(r.revenue) + toPaise(r.benefitCovered)),
  }))

  const sold = withShare.filter((r) => r.unitsSold > 0)

  /**
   * PRICE REVIEW CANDIDATES.
   *
   * A service selling at twice the volume of a typical one is being chosen on
   * something other than price, which is the textbook case for testing a rise.
   * The threshold is deliberately conservative - at least 10 sales AND double
   * the median - so this stays a short list worth reading rather than half the
   * menu flagged every month.
   *
   * The suggested figure is 10% and is a STARTING POINT, not an instruction.
   * Nothing here changes a price; an owner does that on the Services page.
   */
  const medianUnits = median(sold.map((r) => r.unitsSold))
  const priceReview = sold
    .filter((r) => r.unitsSold >= 10 && r.unitsSold >= medianUnits * 2)
    .slice(0, 10)
    .map((r) => ({
      serviceId: r.serviceId,
      name: r.name,
      categoryName: r.categoryName,
      unitsSold: r.unitsSold,
      revenue: r.revenue,
      price: r.price,
      suggestedPrice: fromPaise(Math.round(toPaise(r.price) * 1.1)),
      /** What a 10% rise would have been worth at this month's volume. */
      upside: fromPaise(Math.round(toPaise(r.revenue) * 0.1)),
    }))

  const neverSold = withShare.filter((r) => r.unitsSold === 0)
  const menuUtilisation = rows.length === 0
    ? '0.0'
    : ((sold.length / rows.length) * 100).toFixed(1)

  const categoryRevenue = fromPaise(
    categories.reduce((sum, c) => sum + toPaise(c.revenue), 0),
  )

  /** How concentrated the takings are. Five services carrying a menu is a risk. */
  const topFive = fromPaise(
    sold.slice(0, 5).reduce((sum, r) => sum + toPaise(r.revenue), 0),
  )
  const topFiveShare = share(topFive, serviceRevenue)

  const insights: Insight[] = []

  if (priceReview.length > 0) {
    const totalUpside = fromPaise(
      priceReview.reduce((sum, r) => sum + toPaise(r.upside), 0),
    )
    insights.push({
      tone: 'action',
      title: `${priceReview.length} service${priceReview.length === 1 ? '' : 's'} could carry a higher price`,
      detail: `Led by ${priceReview[0]!.name} at ${priceReview[0]!.unitsSold} sales. A 10% rise across this list would have added about ${rupees(totalUpside)} this month at the same volume.`,
    })
  }

  if (neverSold.length > 0) {
    insights.push({
      tone: 'watch',
      title: `${neverSold.length} of ${rows.length} services sold nothing`,
      detail: `Only ${menuUtilisation}% of the menu moved this month. A service nobody books still costs time to price, train for and explain - worth promoting or retiring.`,
    })
  }

  if (Number(topFiveShare) >= 60 && sold.length > 5) {
    insights.push({
      tone: 'watch',
      title: `Five services are ${topFiveShare}% of service revenue`,
      detail: `The menu is carried by a handful of items. That is efficient, but it also means a price or staffing problem on any one of them hits the whole month.`,
    })
  }

  const bestCategory = categories[0] ?? null
  if (bestCategory) {
    insights.push({
      tone: 'good',
      title: `${bestCategory.category} is the strongest category`,
      detail: `${rupees(bestCategory.revenue)} from ${bestCategory.unitsSold} sales, ${share(bestCategory.revenue, categoryRevenue)}% of service revenue.`,
    })
  }

  return {
    period,
    label: periodLabel(period),
    topServices: sold.slice(0, 10),
    bottomServices: sold.slice(-10).reverse(),
    /** Never sold this month - the list that changes a menu. */
    neverSold,
    /** Selling well enough to test a higher price. */
    priceReview,
    categories: categories.map((c) => ({
      ...c,
      share: share(c.revenue, categoryRevenue),
    })),
    totals: {
      distinctServicesSold: sold.length,
      servicesOnMenu: rows.length,
      menuUtilisation,
      serviceRevenue,
      topFiveShare,
    },
    insights,
  }
}

// -------------------------------------------------------------------- staff

export async function staff(ctx: Ctx, query: { year?: number; month?: number; branchId?: string }) {
  const branchId = resolveBranchScope(ctx, query.branchId)
  const period = resolvePeriod(query)
  const { from, to } = monthRange(period.year, period.month)

  const rows = await repo.staffPerformance(ctx, branchId, from, to)

  const teamRevenue = fromPaise(
    rows.reduce((sum, r) => sum + toPaise(r.serviceRevenue) + toPaise(r.productSales), 0),
  )

  const ranked = rows.map((r, i) => {
    const total = fromPaise(toPaise(r.serviceRevenue) + toPaise(r.productSales))
    return {
      ...r,
      clientsServed: Number(r.clientsServed),
      totalRevenue: total,
      avgPerClient: average(total, Number(r.clientsServed)),
      share: share(total, teamRevenue),
      /** How much of what they sold was retail. Zero means no upselling at all. */
      productAttach: share(r.productSales, total),
      rank: i + 1,
    }
  })

  const commissionTotal = ranked.reduce((sum, r) => sum + toPaise(r.commission), 0)
  const insights: Insight[] = []

  const top = ranked[0]
  if (top) {
    insights.push({
      tone: 'good',
      title: `${top.name} led the month on ${rupees(top.totalRevenue)}`,
      detail: `${top.share}% of what the team brought in, across ${top.clientsServed} client${top.clientsServed === 1 ? '' : 's'} at ${rupees(top.avgPerClient)} each.`,
    })
  }

  /*
   * A wide gap between the top earner and the middle of the team is a training
   * and rota question, not a talent one - it usually means the busiest slots
   * are going to the same person.
   */
  if (ranked.length >= 3) {
    const mid = median(ranked.map((r) => toPaise(r.totalRevenue)))
    if (mid > 0 && toPaise(top!.totalRevenue) >= mid * 2) {
      insights.push({
        tone: 'watch',
        title: 'The team is carried by one person',
        detail: `${top!.name} billed more than twice the team median of ${rupees(fromPaise(Math.round(mid)))}. Worth checking how the busy slots are being allocated.`,
      })
    }
  }

  const noRetail = ranked.filter((r) => toPaise(r.productSales) === 0)
  if (ranked.length > 0 && noRetail.length === ranked.length) {
    insights.push({
      tone: 'action',
      title: 'Nobody sold a single product this month',
      detail: 'Retail earns no commission today, which is exactly why it never gets offered. A small product commission is usually all it takes.',
    })
  } else if (noRetail.length > 0) {
    insights.push({
      tone: 'action',
      title: `${noRetail.length} of ${ranked.length} sold no retail at all`,
      detail: `${noRetail.map((r) => r.name).join(', ')}. Product sales need no extra chair time and add straight to the month.`,
    })
  }

  return {
    period,
    label: periodLabel(period),
    staff: ranked,
    totals: {
      headcount: ranked.length,
      /** What the owner owes in commission for the month. */
      commissionPayable: fromPaise(commissionTotal),
      teamRevenue,
      avgPerStaff: average(teamRevenue, ranked.length),
    },
    insights,
  }
}

// ---------------------------------------------------------------- customers

export async function customers(ctx: Ctx, query: { year?: number; month?: number; branchId?: string }) {
  const branchId = resolveBranchScope(ctx, query.branchId)
  const period = resolvePeriod(query)
  const { from, to } = monthRange(period.year, period.month)

  const [segments, activity, top, mix] = await Promise.all([
    repo.customerSegments(ctx),
    repo.customerActivity(ctx, branchId, from, to),
    repo.topCustomers(ctx, branchId, from, to),
    repo.newVsReturning(ctx, branchId, from, to),
  ])

  const anonymousRate = activity.totalBills === 0
    ? '0.0'
    : ((activity.anonymousBills / activity.totalBills) * 100).toFixed(1)

  /** Of the people who came in, how many had been before. */
  const identified = mix.newCustomers + mix.returningCustomers
  const repeatRate = identified === 0
    ? '0.0'
    : ((mix.returningCustomers / identified) * 100).toFixed(1)

  const membershipRate = segments.total === 0
    ? '0.0'
    : ((segments.members / segments.total) * 100).toFixed(1)

  const insights: Insight[] = []

  if (identified > 0) {
    const healthy = Number(repeatRate) >= 50
    insights.push({
      tone: healthy ? 'good' : 'watch',
      title: `${repeatRate}% of customers this month had been before`,
      detail: `${mix.returningCustomers} returning against ${mix.newCustomers} first-time, worth ${rupees(mix.returningRevenue)} and ${rupees(mix.newRevenue)}. Repeat custom is the cheapest revenue a salon has.`,
    })
  }

  if (Number(anonymousRate) >= 25) {
    insights.push({
      tone: 'action',
      title: `${anonymousRate}% of bills had no customer attached`,
      detail: `${activity.anonymousBills} of ${activity.totalBills} bills were walk-ins with no phone number. Those people cannot be sent a bill, a review link, or a campaign - taking the number at the counter is the whole fix.`,
    })
  }

  if (segments.lapsedRegular > 0) {
    insights.push({
      tone: 'action',
      title: `${segments.lapsedRegular} regulars have stopped coming`,
      detail: 'They visited often and then went quiet for three months. This is the win-back list, and it is the highest-converting audience a WhatsApp campaign has.',
    })
  }

  if (segments.total > 0) {
    insights.push({
      tone: Number(membershipRate) >= 10 ? 'good' : 'watch',
      title: `${membershipRate}% of customers hold a membership`,
      detail: `${segments.members} active members, and ${segments.pastMembers} who let one lapse. A lapsed member has already proved they will pay for a plan, so they are the easiest renewal in the book.`,
    })
  }

  return {
    period,
    label: periodLabel(period),
    segments,
    activity: {
      ...activity,
      /** Share of bills rung up with no customer attached. */
      anonymousRate,
      repeatRate,
      newCustomersBilled: mix.newCustomers,
      returningCustomersBilled: mix.returningCustomers,
      newRevenue: mix.newRevenue,
      returningRevenue: mix.returningRevenue,
      membershipRate,
    },
    topCustomers: top.map((c) => ({ ...c, visits: Number(c.visits) })),
    insights,
  }
}

// ---------------------------------------------------------------- inventory

export async function inventoryReport(ctx: Ctx, query: { year?: number; month?: number; branchId?: string }) {
  const period = resolvePeriod(query)
  const report = await inventory.salesReport(ctx, {
    year: period.year, month: period.month, branchId: query.branchId,
  })

  const withMargin = (r: (typeof report.sold)[number]) => ({
    ...r,
    stockValue: fromPaise(toPaise(r.costPrice) * r.currentStock),
    margin: fromPaise(toPaise(r.sellingPrice) - toPaise(r.costPrice)),
    marginPercent: share(
      fromPaise(toPaise(r.sellingPrice) - toPaise(r.costPrice)),
      r.sellingPrice,
    ),
  })

  const sold = report.sold.map(withMargin)
  const neverSold = report.neverSold.map(withMargin)

  /**
   * Cash sitting on a shelf.
   *
   * Stock that did not move this month, valued at what it cost to buy. This is
   * the number that turns "we have plenty of stock" into a figure an owner can
   * weigh against an order they were about to place.
   */
  const deadStock = neverSold
    .filter((r) => r.currentStock > 0)
    .sort((a, b) => toPaise(b.stockValue) - toPaise(a.stockValue))
  const deadStockValue = fromPaise(
    deadStock.reduce((sum, r) => sum + toPaise(r.stockValue), 0),
  )

  /** At or below the branch's own minimum. The order list. */
  const reorder = [...sold, ...neverSold]
    .filter((r) => r.currentStock <= r.minStockLevel)
    .sort((a, b) => a.currentStock - b.currentStock)

  const stockValueAtCost = fromPaise(
    [...sold, ...neverSold].reduce((sum, r) => sum + toPaise(r.stockValue), 0),
  )
  const productRevenue = fromPaise(
    sold.reduce((sum, r) => sum + toPaise(r.revenue), 0),
  )

  const insights: Insight[] = []

  if (reorder.length > 0) {
    insights.push({
      tone: 'action',
      title: `${reorder.length} product${reorder.length === 1 ? ' is' : 's are'} at or below the reorder level`,
      detail: `Starting with ${reorder[0]!.name} at ${reorder[0]!.currentStock} left. A product that is out of stock cannot be sold, and the customer rarely comes back for it.`,
    })
  }

  if (toPaise(deadStockValue) > 0) {
    insights.push({
      tone: 'watch',
      title: `${rupees(deadStockValue)} of stock did not move`,
      detail: `${deadStock.length} product${deadStock.length === 1 ? '' : 's'} on the shelf sold nothing this month, led by ${deadStock[0]!.name}. That is cash tied up rather than working.`,
    })
  }

  if (sold.length > 0) {
    const bestSeller = sold[0]!
    insights.push({
      tone: 'good',
      title: `${bestSeller.name} is the retail leader`,
      detail: `${bestSeller.unitsSold} sold for ${rupees(bestSeller.revenue)}, at ${bestSeller.marginPercent}% margin. Keep it in sight of the counter.`,
    })
  }

  return {
    ...report,
    sold,
    neverSold,
    deadStock,
    reorder,
    totals: {
      productRevenue,
      stockValueAtCost,
      deadStockValue,
      productsOnList: sold.length + neverSold.length,
      productsSold: sold.length,
    },
    label: periodLabel(period),
    insights,
  }
}

// ----------------------------------------------------------------- branches

/** Super Owner only - enforced at the route. */
export async function branches(ctx: Ctx, query: { year?: number; month?: number }) {
  const period = resolvePeriod(query)
  const { from, to } = monthRange(period.year, period.month)
  const rows = await repo.branchComparison(ctx, from, to)

  const franchiseRevenue = fromPaise(
    rows.reduce((sum, b) => sum + toPaise(b.revenue), 0),
  )

  const shaped = rows.map((b) => {
    const goal = (b.settings as BranchSettings | null)?.monthlyRevenueGoal ?? 600_000
    const pct = goal === 0 ? 0 : Math.round((toPaise(b.revenue) / (goal * 100)) * 1000) / 10
    return {
      branchId: b.branchId,
      code: b.code,
      name: b.name,
      /* Archived branches appear only when they traded in the period. Saying
         so keeps a reader from wondering why a closed branch is listed. */
      isArchived: Boolean(b.isArchived),
      revenue: b.revenue,
      bills: Number(b.bills),
      discounts: b.discounts,
      avgBillValue: average(b.revenue, Number(b.bills)),
      goal: fromPaise(goal * 100),
      goalPercent: pct,
      share: share(b.revenue, franchiseRevenue),
    }
  })

  const insights: Insight[] = []
  const best = shaped[0]
  const worst = shaped.length > 1 ? shaped[shaped.length - 1]! : null

  if (best) {
    insights.push({
      tone: 'good',
      title: `${best.code} led the franchise on ${rupees(best.revenue)}`,
      detail: `${best.share}% of franchise revenue, at ${best.goalPercent}% of its own goal.`,
    })
  }

  if (worst && toPaise(best!.revenue) > 0) {
    insights.push({
      tone: worst.goalPercent < 30 ? 'action' : 'watch',
      title: `${worst.code} is at ${worst.goalPercent}% of goal`,
      detail: `${rupees(worst.revenue)} against ${best!.code}'s ${rupees(best!.revenue)}, on an average bill of ${rupees(worst.avgBillValue)} versus ${rupees(best!.avgBillValue)}. Compare the two on the Services report before assuming it is footfall.`,
    })
  }

  /*
   * Only worth saying across a chain. With a single branch this restates the
   * goal figure that is already on the row above it.
   */
  const behind = shaped.filter((b) => b.goalPercent < 70)
  if (shaped.length > 1 && behind.length > 0) {
    insights.push({
      tone: 'watch',
      title: `${behind.length} of ${shaped.length} branches ${behind.length === 1 ? 'is' : 'are'} under 70% of goal`,
      detail: behind.map((b) => `${b.code} (${b.goalPercent}%)`).join(', ') + '.',
    })
  }

  return {
    period,
    label: periodLabel(period),
    branches: shaped,
    totals: { franchiseRevenue, branchCount: shaped.length },
    insights,
  }
}

// ------------------------------------------------------------ memberships

/** Ascending by value, so every tier table reads Silver, Gold, Royal. */
const TIER_ORDER: MembershipTier[] = ['silver', 'gold', 'royal']
const TIER_LABEL: Record<MembershipTier, string> = {
  silver: 'Silver', gold: 'Gold', royal: 'Royal',
}

const BENEFIT_LABEL: Record<string, string> = {
  haircut: 'Free haircut',
  standard: 'Standard pick',
  premium: 'Premium pick',
  bill_discount: 'One-time bill benefit',
}

/** Utilisation as a percentage of what was granted. "0.0" when none was. */
function used(granted: number, left: number): string {
  return granted === 0 ? '0.0' : (((granted - left) / granted) * 100).toFixed(1)
}

/**
 * MEMBERSHIPS.
 *
 * The question this answers is not "how many did we sell" but "are
 * memberships bringing people back, and what does honouring them cost".
 *
 * Three figures are kept strictly apart and are never added together:
 *
 *   Actual revenue           the fee collected. Money in the till.
 *   Membership service value the list value handed over against an allowance.
 *                            A cost of the programme, never revenue.
 *   Commissionable value     collected + allowance, the base a stylist is paid
 *                            on, because they did the work either way.
 */
export async function memberships(ctx: Ctx, query: { year?: number; month?: number; branchId?: string }) {
  const branchId = resolveBranchScope(ctx, query.branchId)
  const period = resolvePeriod(query)
  const { from, to } = monthRange(period.year, period.month)

  const previous = previousPeriod(period)
  const prevRange = monthRange(previous.year, previous.month)

  const [
    sales, prevSales, standing, redemptions, utilisation, renewals, daily,
    expiring, benefitLines,
  ] = await Promise.all([
    repo.membershipSales(ctx, branchId, from, to),
    repo.membershipSales(ctx, branchId, prevRange.from, prevRange.to),
    repo.membershipStanding(ctx, branchId),
    repo.membershipRedemptions(ctx, branchId, from, to),
    repo.membershipUtilisation(ctx, branchId),
    repo.membershipRenewals(ctx, branchId, from, to),
    repo.membershipSalesDaily(ctx, branchId, from, to),
    repo.membershipsExpiringSoon(ctx, branchId),
    repo.benefitLineTotals(ctx, branchId, from, to),
  ])

  const sold = sales.reduce((n, r) => n + r.sold, 0)
  const revenue = fromPaise(sales.reduce((n, r) => n + toPaise(r.revenue), 0))
  const prevSold = prevSales.reduce((n, r) => n + r.sold, 0)
  const prevRevenue = fromPaise(prevSales.reduce((n, r) => n + toPaise(r.revenue), 0))

  const serviceValue = fromPaise(
    redemptions.reduce((n, r) => n + toPaise(r.serviceValue), 0),
  )
  const redemptionCount = redemptions.reduce((n, r) => n + r.count, 0)

  /** One row per tier, with every tier present even at zero. */
  const byTier = TIER_ORDER.map((tier) => {
    const sale = sales.find((r) => r.tier === tier)
    const stand = standing.find((r) => r.tier === tier)
    const util = utilisation.find((r) => r.tier === tier)
    const spent = redemptions.filter((r) => r.tier === tier)

    const granted =
      (util?.haircutsGranted ?? 0) + (util?.standardGranted ?? 0) + (util?.premiumGranted ?? 0)
    const left =
      (util?.haircutsLeft ?? 0) + (util?.standardLeft ?? 0) + (util?.premiumLeft ?? 0)

    const tierValue = fromPaise(spent.reduce((n, r) => n + toPaise(r.serviceValue), 0))
    const tierRevenue = sale?.revenue ?? '0.00'

    return {
      tier,
      tierName: TIER_LABEL[tier],
      sold: sale?.sold ?? 0,
      revenue: tierRevenue,
      revenueShare: share(tierRevenue, revenue),
      active: stand?.active ?? 0,
      expired: stand?.expired ?? 0,
      cancelled: stand?.cancelled ?? 0,
      expiringSoon: stand?.expiringSoon ?? 0,
      redemptions: spent.reduce((n, r) => n + r.count, 0),
      /** List value handed over. Deliberately not called revenue. */
      serviceValue: tierValue,
      benefitsGranted: granted,
      benefitsLeft: left,
      utilisation: used(granted, left),
      billBenefitUsed: util?.billBenefitUsed ?? 0,
      billBenefitOffered: util?.billBenefitOffered ?? 0,
    }
  })

  /** Every benefit kind spent this month, across tiers. */
  const byBenefit = [...new Set(redemptions.map((r) => r.kind))].map((kind) => {
    const rows = redemptions.filter((r) => r.kind === kind)
    return {
      kind,
      kindName: BENEFIT_LABEL[kind] ?? kind,
      count: rows.reduce((n, r) => n + r.count, 0),
      serviceValue: fromPaise(rows.reduce((n, r) => n + toPaise(r.serviceValue), 0)),
    }
  }).sort((a, b) => b.count - a.count)

  const activeMembers = byTier.reduce((n, r) => n + r.active, 0)
  const expiringSoon = byTier.reduce((n, r) => n + r.expiringSoon, 0)
  const renewalRate = renewals.sold === 0
    ? '0.0'
    : ((renewals.renewals / renewals.sold) * 100).toFixed(1)

  const insights: Insight[] = []

  const soldChange = changePercent(String(sold), String(prevSold))
  if (sold > 0) {
    insights.push({
      tone: 'good',
      title: `${sold} membership${sold === 1 ? '' : 's'} sold for ${rupees(revenue)}`,
      detail: soldChange === null
        ? `Fees are collected up front, so this is money already banked.`
        : `Against ${prevSold} (${rupees(prevRevenue)}) in ${periodLabel(previous)}, a ${Number(soldChange) >= 0 ? 'rise' : 'fall'} of ${Math.abs(Number(soldChange))}%. Fees are collected up front, so this is money already banked.`,
    })
  } else {
    insights.push({
      tone: 'watch',
      title: 'No memberships were sold this month',
      detail: `${activeMembers} member${activeMembers === 1 ? '' : 's'} remain active from earlier sales. A plan is the cheapest way to turn a walk-in into a regular, and it is only ever sold at the counter.`,
    })
  }

  /*
   * The cost of the programme, stated plainly next to the income. An owner
   * who only ever sees the fee will conclude memberships are free money; one
   * who only ever sees the redemptions will kill a scheme that works.
   */
  if (toPaise(serviceValue) > 0) {
    insights.push({
      tone: toPaise(serviceValue) > toPaise(revenue) ? 'watch' : 'good',
      title: `${rupees(serviceValue)} of service value was honoured against benefits`,
      detail: `${redemptionCount} redemption${redemptionCount === 1 ? '' : 's'} this month against ${rupees(revenue)} of fees collected. This counts every redemption including the one-time bill benefit, so it runs above the line-level figure on the Revenue report. It is a cost of the programme, not lost revenue - the customer paid for it when they joined.`,
    })
  }

  if (renewals.sold > 0) {
    insights.push({
      tone: Number(renewalRate) >= 30 ? 'good' : 'watch',
      title: `${renewalRate}% of this month's sales were renewals`,
      detail: `${renewals.renewals} of ${renewals.sold} went to somebody who had held a plan before. A renewal is the clearest signal the programme is doing its job, because the customer has already seen what it is worth.`,
    })
  }

  if (expiringSoon > 0) {
    insights.push({
      tone: 'action',
      title: `${expiringSoon} membership${expiringSoon === 1 ? '' : 's'} lapse within 30 days`,
      detail: expiring.length > 0
        ? `Starting with ${expiring[0]!.customerName} on ${expiring[0]!.endDate}. A membership that lapses unnoticed is a renewal nobody asked for - the full list is in this report.`
        : 'The full list is in this report.',
    })
  }

  /*
   * Unused benefits are not a saving. Somebody who paid for two haircuts and
   * took none did not come back, and they are the least likely to renew.
   */
  const idle = byTier.filter((t) => t.active > 0 && Number(t.utilisation) < 25)
  if (idle.length > 0) {
    insights.push({
      tone: 'action',
      title: `${idle.map((t) => t.tierName).join(' and ')} member${idle.length === 1 && idle[0]!.active === 1 ? '' : 's'} have barely used their benefits`,
      detail: `${idle.map((t) => `${t.tierName} at ${t.utilisation}%`).join(', ')}. An unused benefit is not a saving: it is a customer who has not been back, and they are the least likely to renew.`,
    })
  }

  const bestTier = [...byTier].sort((a, b) => toPaise(b.revenue) - toPaise(a.revenue))[0]
  if (bestTier && toPaise(bestTier.revenue) > 0) {
    insights.push({
      tone: 'good',
      title: `${bestTier.tierName} is the strongest tier`,
      detail: `${bestTier.sold} sold for ${rupees(bestTier.revenue)}, ${bestTier.revenueShare}% of membership income, with ${bestTier.active} currently active.`,
    })
  }

  return {
    period,
    label: periodLabel(period),
    summary: {
      sold,
      /** Fees collected. This is the only figure here that is revenue. */
      revenue,
      soldChange,
      revenueChange: changePercent(revenue, prevRevenue),
      activeMembers,
      expiredMemberships: byTier.reduce((n, r) => n + r.expired, 0),
      cancelledMemberships: byTier.reduce((n, r) => n + r.cancelled, 0),
      expiringSoon,
      renewals: renewals.renewals,
      renewalRate,
      redemptions: redemptionCount,
      /** List value handed over against allowances. NOT revenue. */
      serviceValue,
      /** What a stylist was paid on for benefit-covered work. */
      commissionableValue: benefitLines.commissionable,
      commissionOnBenefitWork: benefitLines.commission,
      collectedOnBenefitLines: benefitLines.collected,
    },
    comparison: {
      period: previous,
      label: periodLabel(previous),
      sold: prevSold,
      revenue: prevRevenue,
    },
    byTier,
    byBenefit,
    daily,
    expiringSoon: expiring,
    insights,
  }
}

// --------------------------------------------------- franchise comparison

/**
 * FRANCHISE COMPARISON.
 *
 * Branch against branch on everything the data can honestly support, plus a
 * ranking and a comparison with the franchise average.
 *
 * There is deliberately NO profitability column. Rent, salaries and utilities
 * are not in this system, so any "profit" here would be revenue wearing a
 * misleading label - and an owner would make a real decision on it.
 */
export async function franchise(ctx: Ctx, query: { year?: number; month?: number }) {
  const period = resolvePeriod(query)
  const { from, to } = monthRange(period.year, period.month)
  const previous = previousPeriod(period)
  const prevRange = monthRange(previous.year, previous.month)

  const [rows, prevRows, mix, revenueMix, staffing, stock, ratings] = await Promise.all([
    repo.branchComparison(ctx, from, to),
    repo.branchComparison(ctx, prevRange.from, prevRange.to),
    repo.customerMixByBranch(ctx, from, to),
    repo.revenueMixByBranch(ctx, from, to),
    repo.staffByBranch(ctx, from, to),
    repo.stockByBranch(ctx),
    repo.ratingsByBranch(ctx, null, from, to),
  ])

  const franchiseRevenue = fromPaise(rows.reduce((n, b) => n + toPaise(b.revenue), 0))
  const franchiseBills = rows.reduce((n, b) => n + Number(b.bills), 0)
  const prevByBranch = new Map(prevRows.map((b) => [b.branchId, b]))
  const avgRevenue = average(franchiseRevenue, rows.length)
  const franchiseAvgBill = average(franchiseRevenue, franchiseBills)

  const branches = rows.map((b) => {
    const prior = prevByBranch.get(b.branchId)
    const customers = mix.get(b.branchId) ?? { customers: 0, newCustomers: 0, returningCustomers: 0 }
    const money = revenueMix.get(b.branchId)
      ?? { services: '0.00', products: '0.00', memberships: '0.00', membershipsSold: 0, benefitsGiven: '0.00' }
    const people = staffing.get(b.branchId) ?? { headcount: 0, top: null }
    const shelf = stock.get(b.branchId) ?? { lowStock: 0, stockValue: '0.00' }
    const rating = ratings.find((r) => r.branchId === b.branchId)

    const goal = (b.settings as BranchSettings | null)?.monthlyRevenueGoal ?? 600_000
    const bills = Number(b.bills)

    return {
      branchId: b.branchId,
      code: b.code,
      name: b.name,
      revenue: b.revenue,
      revenueShare: share(b.revenue, franchiseRevenue),
      revenueChange: prior ? changePercent(b.revenue, prior.revenue) : null,
      previousRevenue: prior?.revenue ?? '0.00',
      bills,
      avgBillValue: average(b.revenue, bills),
      /** Against the franchise average bill, so an outlier is obvious. */
      avgBillVsFranchise: changePercent(average(b.revenue, bills), franchiseAvgBill),
      customers: customers.customers,
      newCustomers: customers.newCustomers,
      returningCustomers: customers.returningCustomers,
      repeatRate: customers.customers === 0
        ? '0.0'
        : ((customers.returningCustomers / customers.customers) * 100).toFixed(1),
      serviceRevenue: money.services,
      productRevenue: money.products,
      membershipRevenue: money.memberships,
      membershipsSold: money.membershipsSold,
      benefitsGiven: money.benefitsGiven,
      discounts: b.discounts,
      headcount: people.headcount,
      topStaff: people.top?.name ?? null,
      topStaffRevenue: people.top?.revenue ?? '0.00',
      lowStock: shelf.lowStock,
      stockValue: shelf.stockValue,
      reviews: rating?.reviews ?? 0,
      averageRating: rating?.averageRating ?? '0.00',
      goal: fromPaise(goal * 100),
      goalPercent: goal === 0 ? 0 : Math.round((toPaise(b.revenue) / (goal * 100)) * 1000) / 10,
      vsAverage: changePercent(b.revenue, avgRevenue),
    }
  })

  const ranked = [...branches].sort((a, b) => toPaise(b.revenue) - toPaise(a.revenue))
  ranked.forEach((b, i) => Object.assign(b, { rank: i + 1 }))

  const withGrowth = branches.filter((b) => b.revenueChange !== null)
  const byGrowth = [...withGrowth].sort(
    (a, b) => Number(b.revenueChange) - Number(a.revenueChange),
  )

  const best = ranked[0] ?? null
  const worst = ranked.length > 1 ? ranked[ranked.length - 1]! : null
  const fastestGrowing = byGrowth[0] ?? null
  const steepestDecline = byGrowth.length > 1 ? byGrowth[byGrowth.length - 1]! : null

  const insights: Insight[] = []

  if (best) {
    insights.push({
      tone: 'good',
      title: `${best.code} leads on ${rupees(best.revenue)}`,
      detail: `${best.revenueShare}% of franchise revenue from ${best.bills} bills, at ${rupees(best.avgBillValue)} a bill and ${best.goalPercent}% of its own goal.`,
    })
  }

  if (worst && best) {
    insights.push({
      tone: worst.goalPercent < 30 ? 'action' : 'watch',
      title: `${worst.code} is the weakest branch at ${rupees(worst.revenue)}`,
      detail: `${worst.bills} bills against ${best.code}'s ${best.bills}, on an average bill of ${rupees(worst.avgBillValue)} versus ${rupees(best.avgBillValue)}. If the average bill is close, the gap is footfall; if it is not, it is what is being sold per visit.`,
    })
  }

  if (fastestGrowing && fastestGrowing.revenueChange !== null && Number(fastestGrowing.revenueChange) > 0) {
    insights.push({
      tone: 'good',
      title: `${fastestGrowing.code} grew fastest, up ${fastestGrowing.revenueChange}%`,
      detail: `${rupees(fastestGrowing.previousRevenue)} to ${rupees(fastestGrowing.revenue)} against ${periodLabel(previous)}, with ${fastestGrowing.newCustomers} new customers. Worth finding out what changed there.`,
    })
  }

  if (steepestDecline && steepestDecline.revenueChange !== null && Number(steepestDecline.revenueChange) < 0) {
    insights.push({
      tone: 'action',
      title: `${steepestDecline.code} fell ${Math.abs(Number(steepestDecline.revenueChange))}%`,
      detail: `${rupees(steepestDecline.previousRevenue)} down to ${rupees(steepestDecline.revenue)}, with a ${steepestDecline.repeatRate}% repeat rate this month.`,
    })
  }

  /*
   * The finding worth more than the ranking: a branch losing revenue AND
   * losing repeat custom is a different problem from one having a quiet month.
   */
  const struggling = branches.filter((b) =>
    b.revenueChange !== null && Number(b.revenueChange) < -10 && Number(b.repeatRate) < 40,
  )
  if (struggling.length > 0) {
    insights.push({
      tone: 'action',
      title: `${struggling.map((b) => b.code).join(', ')} ${struggling.length === 1 ? 'is' : 'are'} losing revenue and repeat custom together`,
      detail: 'Revenue down more than 10% with under 40% of customers returning. That combination is a service problem rather than a slow month, and it does not correct itself.',
    })
  }

  const understocked = branches.filter((b) => b.lowStock > 0)
  if (understocked.length > 0) {
    insights.push({
      tone: 'watch',
      title: `${understocked.length} branch${understocked.length === 1 ? '' : 'es'} ${understocked.length === 1 ? 'has' : 'have'} products at the reorder level`,
      detail: understocked.map((b) => `${b.code} (${b.lowStock})`).join(', ') + '. A product that is out of stock cannot be sold.',
    })
  }

  return {
    period,
    label: periodLabel(period),
    comparison: { period: previous, label: periodLabel(previous) },
    branches: ranked,
    totals: {
      franchiseRevenue,
      branchCount: rows.length,
      bills: franchiseBills,
      avgRevenuePerBranch: avgRevenue,
      avgBillValue: franchiseAvgBill,
      customers: branches.reduce((n, b) => n + b.customers, 0),
      newCustomers: branches.reduce((n, b) => n + b.newCustomers, 0),
      membershipsSold: branches.reduce((n, b) => n + b.membershipsSold, 0),
    },
    best,
    worst,
    fastestGrowing,
    steepestDecline,
    insights,
  }
}

// ---------------------------------------------------- customer experience

/**
 * CUSTOMER EXPERIENCE.
 *
 * Strictly about how customers are experiencing the salon: what they rate it,
 * where that is moving, and which branch needs attention. Not a campaign
 * report - nothing here is about reaching out to anybody.
 *
 * Reviews come from Google Business Profile, which stays inert until the
 * restricted scope is granted. When nothing is connected this report says so
 * rather than drawing an empty chart that reads as "no complaints".
 */
export async function experience(ctx: Ctx, query: { year?: number; month?: number; branchId?: string }) {
  const branchId = resolveBranchScope(ctx, query.branchId)
  const period = resolvePeriod(query)
  const { from, to } = monthRange(period.year, period.month)

  const previous = previousPeriod(period)
  const prevRange = monthRange(previous.year, previous.month)

  /** Six months back, so a trend has something to be a trend of. */
  const trendStart = monthRange(
    period.month > 5 ? period.year : period.year - 1,
    period.month > 5 ? period.month - 5 : period.month + 7,
  ).from

  const [current, prior, spread, trend, coverage] = await Promise.all([
    repo.ratingsByBranch(ctx, branchId, from, to),
    repo.ratingsByBranch(ctx, branchId, prevRange.from, prevRange.to),
    repo.ratingSpread(ctx, branchId, from, to),
    repo.ratingTrend(ctx, branchId, trendStart, to),
    repo.reviewCoverage(ctx),
  ])

  const reviews = current.reduce((n, r) => n + r.reviews, 0)
  const prevReviews = prior.reduce((n, r) => n + r.reviews, 0)

  const weightedAverage = (rows: typeof current) => {
    const total = rows.reduce((n, r) => n + r.reviews, 0)
    if (total === 0) return '0.00'
    const sum = rows.reduce((n, r) => n + Number(r.averageRating) * r.reviews, 0)
    return (sum / total).toFixed(2)
  }

  const averageRating = weightedAverage(current)
  const prevAverage = weightedAverage(prior)

  const priorByBranch = new Map(prior.map((r) => [r.branchId, r]))
  const branches = current.map((r) => {
    const before = priorByBranch.get(r.branchId)
    const movement = before && before.reviews > 0
      ? (Number(r.averageRating) - Number(before.averageRating)).toFixed(2)
      : null
    return {
      ...r,
      previousRating: before?.averageRating ?? null,
      ratingChange: movement,
      positiveRate: r.reviews === 0 ? '0.0' : ((r.positive / r.reviews) * 100).toFixed(1),
      responseRate: r.reviews === 0 ? '0.0' : ((r.replied / r.reviews) * 100).toFixed(1),
    }
  }).sort((a, b) => Number(b.averageRating) - Number(a.averageRating))

  const positive = current.reduce((n, r) => n + r.positive, 0)
  const negative = current.reduce((n, r) => n + r.negative, 0)
  const awaiting = current.reduce((n, r) => n + r.awaiting, 0)
  const replied = current.reduce((n, r) => n + r.replied, 0)

  const insights: Insight[] = []

  /*
   * Say plainly when there is nothing to measure. An empty experience report
   * reads as "no complaints", which is the opposite of the truth when the
   * source is simply not connected.
   */
  if (coverage.linked === 0) {
    insights.push({
      tone: 'watch',
      title: 'No branch is linked to a Google location yet',
      detail: `Reviews cannot be collected until Google Business Profile access is granted and each branch has its location id set. ${coverage.branches} branch${coverage.branches === 1 ? '' : 'es'} are waiting. Until then this report has nothing to measure, which is not the same as nothing to worry about.`,
    })
  } else if (reviews === 0) {
    insights.push({
      tone: 'watch',
      title: `No reviews arrived in ${periodLabel(period)}`,
      detail: `${coverage.linked} of ${coverage.branches} branches are linked. Every bill sent over WhatsApp carries the review link, so no reviews at all usually means the messages are not going out.`,
    })
  } else {
    const movement = prevReviews > 0
      ? (Number(averageRating) - Number(prevAverage)).toFixed(2)
      : null

    insights.push({
      tone: Number(averageRating) >= 4 ? 'good' : Number(averageRating) >= 3 ? 'watch' : 'action',
      title: `Average rating is ${averageRating} across ${reviews} review${reviews === 1 ? '' : 's'}`,
      detail: movement === null
        ? `${positive} at four stars or better, ${negative} at two or below.`
        : `${Number(movement) >= 0 ? 'Up' : 'Down'} ${Math.abs(Number(movement))} on ${periodLabel(previous)}'s ${prevAverage}. ${positive} at four stars or better, ${negative} at two or below.`,
    })

    const falling = branches.filter((b) => b.ratingChange !== null && Number(b.ratingChange) <= -0.3)
    if (falling.length > 0) {
      insights.push({
        tone: 'action',
        title: `${falling.map((b) => b.branchCode).join(', ')} ${falling.length === 1 ? 'is' : 'are'} rating lower than last month`,
        detail: falling.map((b) => `${b.branchCode} ${b.previousRating} to ${b.averageRating}`).join(', ') + '. A rating that moves down by a third of a star in a month is a change in the room, not noise.',
      })
    }

    const rising = branches.filter((b) => b.ratingChange !== null && Number(b.ratingChange) >= 0.3)
    if (rising.length > 0) {
      insights.push({
        tone: 'good',
        title: `${rising.map((b) => b.branchCode).join(', ')} improved`,
        detail: rising.map((b) => `${b.branchCode} ${b.previousRating} to ${b.averageRating}`).join(', ') + '. Worth knowing what changed, so it can be repeated elsewhere.',
      })
    }

    if (branches.length > 1) {
      const top = branches[0]!
      const bottom = branches[branches.length - 1]!
      if (Number(top.averageRating) - Number(bottom.averageRating) >= 0.5) {
        insights.push({
          tone: 'watch',
          title: `${top.branchCode} rates ${(Number(top.averageRating) - Number(bottom.averageRating)).toFixed(2)} higher than ${bottom.branchCode}`,
          detail: `${top.branchCode} at ${top.averageRating} against ${bottom.branchCode} at ${bottom.averageRating}. The same menu and the same prices, so the difference is in the service.`,
        })
      }
    }

    if (awaiting > 0) {
      insights.push({
        tone: 'action',
        title: `${awaiting} review${awaiting === 1 ? '' : 's'} waiting for a reply`,
        detail: 'Anything at three stars or below is held for an owner rather than answered automatically. An unanswered complaint stays on the profile permanently.',
      })
    }

    if (prevReviews > 0) {
      const volumeChange = Number(changePercent(String(reviews), String(prevReviews)) ?? '0')
      if (Math.abs(volumeChange) >= 40) {
        insights.push({
          tone: volumeChange > 0 ? 'good' : 'watch',
          title: `Review volume ${volumeChange > 0 ? 'rose' : 'fell'} ${Math.abs(volumeChange)}%`,
          detail: `${reviews} this month against ${prevReviews} last. A sharp fall usually means the post-billing message stopped going out rather than that customers stopped caring.`,
        })
      }
    }
  }

  return {
    period,
    label: periodLabel(period),
    connected: coverage.linked > 0,
    coverage,
    summary: {
      reviews,
      averageRating,
      previousAverage: prevAverage,
      ratingChange: prevReviews > 0
        ? (Number(averageRating) - Number(prevAverage)).toFixed(2)
        : null,
      positive,
      neutral: current.reduce((n, r) => n + r.neutral, 0),
      negative,
      positiveRate: reviews === 0 ? '0.0' : ((positive / reviews) * 100).toFixed(1),
      replied,
      awaitingReply: awaiting,
      responseRate: reviews === 0 ? '0.0' : ((replied / reviews) * 100).toFixed(1),
    },
    spread,
    branches,
    trend,
    insights,
  }
}

// ------------------------------------------------------- executive summary

export type ExecutiveSection = {
  id: string
  title: string
  /** One paragraph an owner can read on its own. */
  summary: string
  findings: Insight[]
}

export type RecommendedAction = {
  /** 1 is the thing to do first. */
  priority: number
  title: string
  detail: string
}

/** Findings a section could not produce, and honestly why. */
type Unavailable = { area: string; reason: string }

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`

/**
 * THE EXECUTIVE SUMMARY.
 *
 * Not a wall of KPI cards. It runs the other nine reports, keeps the findings
 * that matter, and adds the ones that only exist when you look across them -
 * a branch losing revenue is a slow month, a branch losing revenue AND repeat
 * custom AND its rating is a business problem, and no single report can say so.
 *
 * Everything here is derived from the same builders the individual reports
 * use, so the summary and the detail can never disagree.
 *
 * What it cannot compute, it names. A section quietly missing because a query
 * needed a branch is worse than one that says which branch to pick.
 */
export async function executive(ctx: Ctx, query: { year?: number; month?: number; branchId?: string }) {
  const period = resolvePeriod(query)
  const branchId = resolveBranchScope(ctx, query.branchId)
  const scoped = { year: period.year, month: period.month, branchId: query.branchId }

  const unavailable: Unavailable[] = []

  const [rev, srv, stf, cus, mem, exp] = await Promise.all([
    revenue(ctx, scoped),
    services(ctx, scoped),
    staff(ctx, scoped),
    customers(ctx, scoped),
    memberships(ctx, scoped),
    experience(ctx, scoped),
  ])

  /* Stock is tracked per branch, so a Super Owner spanning the chain has no
     single shelf to report on. Say which, rather than dropping the section. */
  const inv = branchId
    ? await inventoryReport(ctx, { ...scoped, branchId })
    : null
  if (!inv) {
    unavailable.push({
      area: 'Inventory',
      reason: 'Stock is tracked per branch. Choose a working branch to include it.',
    })
  }

  /* Branch comparison is a Super Owner view by definition. */
  const fra = ctx.role === 'super_owner' ? await franchise(ctx, scoped) : null
  if (!fra) {
    unavailable.push({
      area: 'Branch comparison',
      reason: 'Comparing branches is a Super Owner view. An Owner sees their own branch throughout.',
    })
  }

  // ---- the numbers worth leading with ----------------------------------
  const headline = {
    revenue: rev.summary.revenue,
    revenueChange: rev.comparison.revenueChange,
    bills: rev.summary.bills,
    avgBillValue: rev.summary.avgBillValue,
    customersVisited: cus.activity.customersVisited,
    repeatRate: cus.activity.repeatRate,
    membershipRevenue: mem.summary.revenue,
    membershipsSold: mem.summary.sold,
    commissionPayable: stf.totals.commissionPayable,
    averageRating: exp.summary.averageRating,
    reviews: exp.summary.reviews,
  }

  // ---- findings that only exist across reports --------------------------
  const crossCutting: Insight[] = []

  /*
   * The single most valuable line in this whole report. Any one of these on
   * its own is noise; all three together is a branch in trouble, and nobody
   * reading one report at a time would ever see it.
   */
  if (fra) {
    for (const b of fra.branches) {
      const declining = b.revenueChange !== null && Number(b.revenueChange) < -5
      const losingRepeat = Number(b.repeatRate) < 40 && b.customers > 0
      const ratingRow = exp.branches.find((r) => r.branchId === b.branchId)
      const ratingFalling =
        ratingRow?.ratingChange != null && Number(ratingRow.ratingChange) < 0

      const signals = [declining, losingRepeat, ratingFalling].filter(Boolean).length
      if (signals >= 2) {
        crossCutting.push({
          tone: 'action',
          title: `${b.code} is weakening on more than one measure at once`,
          detail: [
            declining ? `revenue ${b.revenueChange}%` : null,
            losingRepeat ? `only ${b.repeatRate}% of customers returning` : null,
            ratingFalling ? `rating ${ratingRow!.previousRating} to ${ratingRow!.averageRating}` : null,
          ].filter(Boolean).join(', ') +
            '. Separately each of these is a quiet month; together they are a service problem that will not correct itself.',
        })
      }
    }
  }

  /*
   * Members who bought benefits and never came back to spend them. This joins
   * the membership utilisation figure to the repeat rate, and neither report
   * can see the other half.
   */
  const idleTiers = mem.byTier.filter((t) => t.active > 0 && Number(t.utilisation) < 25)
  if (idleTiers.length > 0 && Number(cus.activity.repeatRate) < 60) {
    crossCutting.push({
      tone: 'action',
      title: 'Members are paying and then not coming back',
      detail: `${idleTiers.map((t) => `${t.tierName} at ${t.utilisation}% of benefits used`).join(', ')}, against a ${cus.activity.repeatRate}% repeat rate overall. The plans are selling; the return visit they were meant to buy is not happening.`,
    })
  }

  /*
   * A wide menu nobody buys from costs training, pricing and explaining. Only
   * visible when utilisation and concentration are read together.
   */
  if (
    Number(srv.totals.menuUtilisation) < 40 &&
    Number(srv.totals.topFiveShare) >= 50 &&
    srv.totals.servicesOnMenu > 20
  ) {
    crossCutting.push({
      tone: 'watch',
      title: 'The menu is far wider than what actually sells',
      detail: `${srv.totals.distinctServicesSold} of ${srv.totals.servicesOnMenu} services sold at all, and the top five carried ${srv.totals.topFiveShare}% of service revenue. Everything on the menu costs pricing, training and explaining whether or not anyone books it.`,
    })
  }

  /*
   * Retail is the cheapest revenue in a salon - no chair time. Three separate
   * reports each hold one third of the reason it is not selling.
   */
  const noRetail = Number(rev.summary.productShare) < 5
  const nobodySelling = stf.staff.length > 0 && stf.staff.every((s) => toPaise(s.productSales) === 0)
  if (noRetail && nobodySelling) {
    crossCutting.push({
      tone: 'action',
      title: 'Retail is not being sold by anyone',
      detail: `Products were ${rev.summary.productShare}% of takings and not one of ${plural(stf.staff.length, 'stylist')} sold any${inv && toPaise(inv.totals.deadStockValue) > 0 ? `, while ${rupees(inv.totals.deadStockValue)} of stock sat unsold` : ''}. Retail needs no extra chair time, and it currently earns no commission - which is exactly why it never gets offered.`,
    })
  }

  // ---- sections ---------------------------------------------------------
  const revenueMovement = rev.comparison.revenueChange === null
    ? 'with no prior month to compare against'
    : `${Number(rev.comparison.revenueChange) >= 0 ? 'up' : 'down'} ${Math.abs(Number(rev.comparison.revenueChange))}% on ${rev.comparison.label}`

  const sections: ExecutiveSection[] = [
    {
      id: 'overview',
      title: 'Overall business performance',
      summary: `${rupees(rev.summary.revenue)} taken across ${plural(rev.summary.bills, 'bill')}, ${revenueMovement}, at an average bill of ${rupees(rev.summary.avgBillValue)}. Services carried ${rev.summary.serviceShare}% of takings, retail ${rev.summary.productShare}% and membership fees ${rev.summary.membershipShare}%. ${plural(cus.activity.customersVisited, 'customer')} came in, ${cus.activity.repeatRate}% of them for the second time or more.${fra ? ` Across ${plural(fra.totals.branchCount, 'branch', 'branches')}, ${fra.best ? `${fra.best.code} led on ${rupees(fra.best.revenue)}` : 'no branch billed anything'}.` : ''}`,
      findings: crossCutting,
    },
    {
      id: 'revenue',
      title: 'Revenue and services',
      summary: `${rupees(rev.summary.serviceRevenue)} of service revenue from ${srv.totals.distinctServicesSold} of ${srv.totals.servicesOnMenu} services on the menu, with the top five carrying ${srv.totals.topFiveShare}%. Discounting cost ${rupees(rev.summary.discounts)}, ${rev.summary.discountRate}% of menu price.${rev.quietestDay && rev.busiestDay ? ` ${rev.quietestDay.dayName} is the quietest day at ${rupees(rev.quietestDay.avgPerDay)} against ${rev.busiestDay.dayName}'s ${rupees(rev.busiestDay.avgPerDay)}.` : ''}`,
      findings: [...rev.insights, ...srv.insights],
    },
    {
      id: 'customers',
      title: 'Customers',
      summary: `${plural(cus.segments.total, 'customer')} on the books, ${cus.segments.regular} of them regulars. ${cus.activity.newCustomersBilled} came for the first time this month and ${cus.activity.returningCustomersBilled} came back, worth ${rupees(cus.activity.newRevenue)} and ${rupees(cus.activity.returningRevenue)} respectively. ${cus.activity.anonymousRate}% of bills were rung up with no customer attached.`,
      findings: cus.insights,
    },
    {
      id: 'staff',
      title: 'Staff',
      summary: `${plural(stf.totals.headcount, 'person')} billed work this month for ${rupees(stf.totals.teamRevenue)}, an average of ${rupees(stf.totals.avgPerStaff)} each, with ${rupees(stf.totals.commissionPayable)} payable in commission.${stf.staff[0] ? ` ${stf.staff[0].name} led on ${rupees(stf.staff[0].totalRevenue)}.` : ''}`,
      findings: stf.insights,
    },
    {
      id: 'inventory',
      title: 'Inventory',
      summary: inv
        ? `${rupees(inv.totals.productRevenue)} of retail from ${inv.totals.productsSold} of ${inv.totals.productsOnList} products, with ${rupees(inv.totals.stockValueAtCost)} of stock on the shelf at cost and ${rupees(inv.totals.deadStockValue)} of it not moving. ${plural(inv.reorder.length, 'product is', 'products are')} at or below the reorder level.`
        : 'Stock is tracked per branch. Choose a working branch to include inventory in this summary.',
      findings: inv?.insights ?? [],
    },
    {
      id: 'branches',
      title: 'Branches',
      summary: fra
        ? `${rupees(fra.totals.franchiseRevenue)} across ${plural(fra.totals.branchCount, 'branch', 'branches')}, averaging ${rupees(fra.totals.avgRevenuePerBranch)} each.${fra.best && fra.worst ? ` ${fra.best.code} leads on ${rupees(fra.best.revenue)}; ${fra.worst.code} trails on ${rupees(fra.worst.revenue)}.` : ''}${fra.fastestGrowing?.revenueChange ? ` Fastest growth was ${fra.fastestGrowing.code} at ${fra.fastestGrowing.revenueChange}%.` : ''}`
        : 'Comparing branches is a Super Owner view. This summary covers your own branch throughout.',
      findings: fra?.insights ?? [],
    },
    {
      id: 'memberships',
      title: 'Memberships',
      summary: `${plural(mem.summary.sold, 'membership')} sold for ${rupees(mem.summary.revenue)} in fees, with ${plural(mem.summary.activeMembers, 'member')} currently active. ${rupees(mem.summary.serviceValue)} of service value was honoured against benefits across ${plural(mem.summary.redemptions, 'redemption')} - a cost of the programme, not lost revenue. ${mem.summary.renewalRate}% of sales were renewals${mem.summary.expiringSoon > 0 ? `, and ${plural(mem.summary.expiringSoon, 'membership')} lapse within 30 days` : ''}.`,
      findings: mem.insights,
    },
    {
      id: 'experience',
      title: 'Customer experience',
      summary: exp.connected
        ? `${exp.summary.averageRating} average across ${plural(exp.summary.reviews, 'review')}, ${exp.summary.positiveRate}% of them at four stars or better.${exp.summary.awaitingReply > 0 ? ` ${plural(exp.summary.awaitingReply, 'review')} are waiting for a reply.` : ''}`
        : `Google Business Profile is not connected yet, so there is nothing to measure. ${exp.coverage.linked} of ${plural(exp.coverage.branches, 'branch', 'branches')} have a location linked.`,
      findings: exp.insights,
    },
  ]

  // ---- what is going well, what is not ----------------------------------
  const every = sections.flatMap((s) => s.findings)

  const goingWell = every.filter((i) => i.tone === 'good').slice(0, 6)
  const needsAttention = [
    ...every.filter((i) => i.tone === 'action'),
    ...every.filter((i) => i.tone === 'watch'),
  ].slice(0, 8)

  /*
   * Actions, ordered by what would move the business most rather than by which
   * report happened to produce them. Cross-cutting findings come first because
   * they are the ones nobody would otherwise have spotted.
   */
  const actions: RecommendedAction[] = []
  const addAction = (title: string, detail: string) => {
    if (actions.some((a) => a.title === title)) return
    actions.push({ priority: actions.length + 1, title, detail })
  }

  for (const finding of crossCutting) {
    addAction(finding.title, finding.detail)
  }

  if (rev.quietestDay && rev.busiestDay && toPaise(rev.busiestDay.avgPerDay) > 0) {
    const gap = 100 - Number(share(rev.quietestDay.avgPerDay, rev.busiestDay.avgPerDay))
    if (gap >= 25) {
      addAction(
        `Put an off-peak discount on ${rev.quietestDay.dayName}`,
        `${rev.quietestDay.dayName} takes ${gap.toFixed(0)}% less than ${rev.busiestDay.dayName}. A rule on the quiet day is the cheapest way to move work off the busy end of the week, and it is set up in Settings under Discounts.`,
      )
    }
  }

  if (srv.priceReview.length > 0) {
    const upside = fromPaise(srv.priceReview.reduce((n, r) => n + toPaise(r.upside), 0))
    addAction(
      `Review the price on ${plural(srv.priceReview.length, 'service')}`,
      `Led by ${srv.priceReview[0]!.name} at ${srv.priceReview[0]!.unitsSold} sales. These are chosen on something other than price; a 10% rise across the list would have been worth about ${rupees(upside)} at this month's volume.`,
    )
  }

  if (mem.summary.expiringSoon > 0) {
    addAction(
      `Call the ${plural(mem.summary.expiringSoon, 'member')} whose plan lapses this month`,
      'A renewal is the cheapest membership sale there is, because the customer has already seen what the plan is worth. The named list is in the Memberships report.',
    )
  }

  if (cus.segments.lapsedRegular > 0) {
    addAction(
      `Win back the ${plural(cus.segments.lapsedRegular, 'lapsed regular')}`,
      'These customers visited often and then stopped for three months. They are the highest-converting audience a WhatsApp campaign has, and the list is in the Customers report.',
    )
  }

  if (inv && inv.reorder.length > 0) {
    addAction(
      `Reorder ${plural(inv.reorder.length, 'product')}`,
      `Starting with ${inv.reorder[0]!.name} at ${inv.reorder[0]!.currentStock} left. A product that is out of stock cannot be sold, and the customer rarely comes back for it.`,
    )
  }

  if (Number(cus.activity.anonymousRate) >= 25) {
    addAction(
      'Take the phone number at the counter',
      `${cus.activity.anonymousRate}% of bills had no customer attached. Those people cannot be sent their bill, a review link, or anything else - and they never appear in any of these reports.`,
    )
  }

  if (exp.summary.awaitingReply > 0) {
    addAction(
      `Answer ${plural(exp.summary.awaitingReply, 'review')} waiting for approval`,
      'Anything at three stars or below is held for an owner rather than answered automatically. An unanswered complaint stays on the profile permanently.',
    )
  }

  return {
    period,
    label: periodLabel(period),
    comparison: rev.comparison,
    headline,
    sections,
    goingWell,
    needsAttention,
    actions: actions.slice(0, 8),
    unavailable,
    /**
     * The headline list, as every other report carries.
     *
     * Deduplicated by title: a cross-cutting finding is also, by definition,
     * something that needs attention, so it appears in both lists and would
     * otherwise print twice at the top of the summary.
     */
    insights: [...crossCutting, ...needsAttention]
      .filter((insight, i, all) => all.findIndex((o) => o.title === insight.title) === i)
      .slice(0, 8),
  }
}
