import ExcelJS from 'exceljs'
import PDFDocument from 'pdfkit'
import type { Insight, ReportKind } from './reports.service.js'

/**
 * Excel and PDF export for the monthly reports.
 *
 * Both are generated on demand and streamed - a report is cheap to rebuild and
 * a stored copy would be stale the moment someone voids an invoice.
 *
 * Excel is the format the client's accountant will actually want. The PDF is
 * the one that gets forwarded, printed and put in front of an investor, so it
 * is laid out as a document rather than a table dump: a masthead, the month's
 * findings first, KPI tiles, then the detail.
 */

// --- palette. Ink on paper, gold for emphasis only. ------------------------
const GOLD = '#B8860B'
const GOLD_SOFT = '#F6EFDD'
const GOLD_HAIR = '#E4D5A8'
const INK = '#14130F'
const BODY = '#33312B'
const MUTED = '#8A8577'
const HAIRLINE = '#E7E3D9'
const BAND = '#1B1A16'
const ZEBRA = '#FBF9F4'
const GREEN = '#1F6B4A'
const AMBER = '#B7791F'

/** Excel wants ARGB. Kept in step with the PDF palette above. */
const XL_GOLD = 'FFB8860B'
const XL_BAND = 'FF1B1A16'
const XL_ZEBRA = 'FFFBF9F4'
const XL_SOFT = 'FFF6EFDD'
const XL_INK = 'FF14130F'
const XL_MUTED = 'FF8A8577'

/** Every report carries a human label and its findings; the rest varies. */
export type ReportData = { label: string } & Record<string, unknown>

type Column = {
  header: string
  key: string
  /** Relative width. Shared by both exporters, so columns line up. */
  width?: number
  money?: boolean
  /** Rendered as "12.4%". */
  percent?: boolean
  align?: 'left' | 'right'
}

type Sheet = {
  name: string
  columns: Column[]
  rows: Record<string, unknown>[]
  /** Rendered as KPI tiles above the table. */
  summary?: { label: string; value: string }[]
  /** One line under the sheet title, when the table needs explaining. */
  note?: string
  /**
   * A paragraph instead of, or as well as, a table. The Executive Summary is
   * written to be read rather than scanned, and a section of it is prose with
   * findings under it - not a grid.
   */
  prose?: string
  /** Findings belonging to this section, rendered as the coloured blocks. */
  findings?: Insight[]
}

const TONE_LABEL: Record<Insight['tone'], string> = {
  good: 'STRENGTH',
  watch: 'WATCH',
  action: 'ACTION',
}

const TONE_COLOUR: Record<Insight['tone'], string> = {
  good: GREEN,
  watch: AMBER,
  action: GOLD,
}

/** Indian grouping, so a five-figure total is readable at a glance. */
const inr = (amount: unknown) =>
  `Rs ${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(amount ?? 0))}`

function cellText(column: Column, raw: unknown): string {
  if (raw == null || raw === '') return '-'
  if (column.money) return inr(raw)
  if (column.percent) return `${raw}%`
  return String(raw)
}

/**
 * Shapes one report into the sheets both exporters render.
 *
 * Each report has a different shape, and this switch is the single place that
 * knows all of them - so the field access below is intentionally loose rather
 * than six near-identical typed branches. If a key is renamed upstream, the
 * smoke test catches it as an empty column.
 */
export function toSheets(kind: ReportKind, data: ReportData): Sheet[] {
  // Deliberate escape hatch. Six reports have six different shapes and this
  // switch is the only code that touches all of them; declaring six near
  // identical interfaces would add lines without adding safety, since the data
  // comes straight from our own service functions.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = data as Record<string, any>

  switch (kind) {
    case 'revenue': {
      const c = d.comparison
      const arrow = (v: string | null) =>
        v == null ? 'no prior month' : `${Number(v) >= 0 ? '+' : ''}${v}% vs ${c.label}`

      return [
        {
          name: 'Revenue',
          summary: [
            { label: 'Total revenue', value: inr(d.summary.revenue) },
            { label: 'Bills', value: String(d.summary.bills) },
            { label: 'Average bill', value: inr(d.summary.avgBillValue) },
            { label: 'vs last month', value: arrow(c.revenueChange) },
            { label: 'Services', value: `${inr(d.summary.serviceRevenue)}  (${d.summary.serviceShare}%)` },
            { label: 'Products', value: `${inr(d.summary.productRevenue)}  (${d.summary.productShare}%)` },
            { label: 'Membership fees', value: `${inr(d.summary.membershipRevenue)}  (${d.summary.membershipShare}%)` },
            { label: 'Benefits honoured', value: inr(d.summary.benefitsGiven) },
            { label: 'Discounts given', value: `${inr(d.summary.discounts)}  (${d.summary.discountRate}%)` },
            { label: 'Cash', value: `${inr(d.summary.cash)}  (${d.summary.cashShare}%)` },
            { label: 'UPI', value: `${inr(d.summary.upi)}  (${d.summary.upiShare}%)` },
            { label: 'Card', value: `${inr(d.summary.card)}  (${d.summary.cardShare}%)` },
          ],
          columns: [
            { header: 'Date', key: 'date', width: 16 },
            { header: 'Bills', key: 'bills', width: 10, align: 'right' },
            { header: 'Revenue', key: 'revenue', width: 18, money: true },
          ],
          rows: d.daily,
        },
        {
          name: 'By day of the week',
          note: 'Averaged over how many of each day the month held, so a five-Saturday month does not flatter Saturday.',
          columns: [
            { header: 'Day', key: 'dayName', width: 18 },
            { header: 'Days', key: 'occurrences', width: 10, align: 'right' },
            { header: 'Bills', key: 'bills', width: 10, align: 'right' },
            { header: 'Revenue', key: 'revenue', width: 18, money: true },
            { header: 'Average per day', key: 'avgPerDay', width: 18, money: true },
          ],
          rows: d.byWeekday,
        },
      ]
    }

    case 'services': {
      const sheets: Sheet[] = [
        {
          name: 'Best sellers',
          summary: [
            { label: 'Service revenue', value: inr(d.totals.serviceRevenue) },
            { label: 'Services sold', value: `${d.totals.distinctServicesSold} of ${d.totals.servicesOnMenu}` },
            { label: 'Menu in use', value: `${d.totals.menuUtilisation}%` },
            { label: 'Top five are', value: `${d.totals.topFiveShare}% of service revenue` },
          ],
          columns: [
            { header: 'Service', key: 'name', width: 34 },
            { header: 'Category', key: 'categoryName', width: 20 },
            { header: 'For', key: 'gender', width: 10 },
            { header: 'Sold', key: 'unitsSold', width: 9, align: 'right' },
            { header: 'Revenue', key: 'revenue', width: 16, money: true },
            { header: 'Share', key: 'share', width: 9, percent: true, align: 'right' },
            { header: 'Covered by membership', key: 'benefitCovered', width: 18, money: true },
          ],
          rows: d.topServices,
        },
      ]

      if (d.priceReview?.length) {
        sheets.push({
          name: 'Room to raise the price',
          note: 'Selling at twice the volume of a typical service. The suggested figure is a 10% starting point for a conversation, not an instruction.',
          columns: [
            { header: 'Service', key: 'name', width: 34 },
            { header: 'Category', key: 'categoryName', width: 20 },
            { header: 'Sold', key: 'unitsSold', width: 9, align: 'right' },
            { header: 'Price now', key: 'price', width: 14, money: true },
            { header: 'Suggested', key: 'suggestedPrice', width: 14, money: true },
            { header: 'Revenue', key: 'revenue', width: 16, money: true },
            { header: 'Extra at this volume', key: 'upside', width: 18, money: true },
          ],
          rows: d.priceReview,
        })
      }

      sheets.push(
        {
          name: 'Sold nothing this month',
          note: 'Still on the menu, and still costing time to price, train for and explain.',
          columns: [
            { header: 'Service', key: 'name', width: 34 },
            { header: 'Category', key: 'categoryName', width: 20 },
            { header: 'For', key: 'gender', width: 10 },
            { header: 'Price', key: 'price', width: 14, money: true },
          ],
          rows: d.neverSold,
        },
        {
          name: 'By category',
          columns: [
            { header: 'Category', key: 'category', width: 26 },
            { header: 'Sold', key: 'unitsSold', width: 10, align: 'right' },
            { header: 'Revenue', key: 'revenue', width: 18, money: true },
            { header: 'Share', key: 'share', width: 10, percent: true, align: 'right' },
          ],
          rows: d.categories,
        },
      )

      return sheets
    }

    case 'staff':
      return [{
        name: 'Staff',
        summary: [
          { label: 'Team revenue', value: inr(d.totals.teamRevenue) },
          { label: 'Commission payable', value: inr(d.totals.commissionPayable) },
          { label: 'Staff with sales', value: String(d.totals.headcount) },
          { label: 'Average per person', value: inr(d.totals.avgPerStaff) },
        ],
        columns: [
          { header: '#', key: 'rank', width: 6, align: 'right' },
          { header: 'Name', key: 'name', width: 22 },
          { header: 'Branch', key: 'branchName', width: 18 },
          { header: 'Services', key: 'serviceRevenue', width: 15, money: true },
          { header: 'Products', key: 'productSales', width: 14, money: true },
          { header: 'Total', key: 'totalRevenue', width: 15, money: true },
          { header: 'Share', key: 'share', width: 9, percent: true, align: 'right' },
          { header: 'Clients', key: 'clientsServed', width: 9, align: 'right' },
          { header: 'Avg/client', key: 'avgPerClient', width: 14, money: true },
          { header: 'Retail %', key: 'productAttach', width: 10, percent: true, align: 'right' },
          { header: 'Commission', key: 'commission', width: 15, money: true },
        ],
        rows: d.staff,
      }]

    case 'customers':
      return [{
        name: 'Customers',
        summary: [
          { label: 'Total customers', value: String(d.segments.total) },
          { label: 'Regular', value: String(d.segments.regular) },
          { label: 'New', value: String(d.segments.new) },
          { label: 'Inactive', value: String(d.segments.inactive) },
          { label: 'Lapsed regulars', value: `${d.segments.lapsedRegular}  (win-back list)` },
          { label: 'Active members', value: String(d.segments.members) },
          { label: 'Lapsed members', value: String(d.segments.pastMembers) },
          { label: 'Membership take-up', value: `${d.activity.membershipRate}%` },
          { label: 'Visited this month', value: String(d.activity.customersVisited) },
          { label: 'Came back', value: `${d.activity.returningCustomersBilled}  (${d.activity.repeatRate}%)` },
          { label: 'First-time', value: String(d.activity.newCustomersBilled) },
          { label: 'Walk-in bills', value: `${d.activity.anonymousBills}  (${d.activity.anonymousRate}%)` },
        ],
        note: 'The table below is the month\'s highest-spending customers, which is the list a targeted campaign should start from.',
        columns: [
          { header: 'Customer', key: 'name', width: 26 },
          { header: 'Phone', key: 'phone', width: 16 },
          { header: 'Segment', key: 'category', width: 12 },
          { header: 'Visits', key: 'visits', width: 10, align: 'right' },
          { header: 'Spent', key: 'spent', width: 18, money: true },
        ],
        rows: d.topCustomers,
      }]

    case 'inventory': {
      const sheets: Sheet[] = [{
        name: 'Sold',
        summary: [
          { label: 'Product revenue', value: inr(d.totals.productRevenue) },
          { label: 'Stock at cost', value: inr(d.totals.stockValueAtCost) },
          { label: 'Not moving', value: inr(d.totals.deadStockValue) },
          { label: 'Products sold', value: `${d.totals.productsSold} of ${d.totals.productsOnList}` },
        ],
        columns: [
          { header: 'Product', key: 'name', width: 30 },
          { header: 'Brand', key: 'brand', width: 16 },
          { header: 'Units', key: 'unitsSold', width: 9, align: 'right' },
          { header: 'Revenue', key: 'revenue', width: 16, money: true },
          { header: 'Margin', key: 'margin', width: 13, money: true },
          { header: 'Margin %', key: 'marginPercent', width: 10, percent: true, align: 'right' },
          { header: 'In stock', key: 'currentStock', width: 10, align: 'right' },
        ],
        rows: d.sold,
      }]

      if (d.reorder?.length) {
        sheets.push({
          name: 'Order these',
          note: 'At or below the minimum level set for this branch.',
          columns: [
            { header: 'Product', key: 'name', width: 30 },
            { header: 'Brand', key: 'brand', width: 16 },
            { header: 'In stock', key: 'currentStock', width: 10, align: 'right' },
            { header: 'Minimum', key: 'minStockLevel', width: 10, align: 'right' },
            { header: 'Sold this month', key: 'unitsSold', width: 14, align: 'right' },
          ],
          rows: d.reorder,
        })
      }

      if (d.deadStock?.length) {
        sheets.push({
          name: 'Cash sitting on the shelf',
          note: 'Sold nothing this month but still in stock, valued at what it cost to buy.',
          columns: [
            { header: 'Product', key: 'name', width: 30 },
            { header: 'Brand', key: 'brand', width: 16 },
            { header: 'In stock', key: 'currentStock', width: 10, align: 'right' },
            { header: 'Cost each', key: 'costPrice', width: 13, money: true },
            { header: 'Tied up', key: 'stockValue', width: 16, money: true },
          ],
          rows: d.deadStock,
        })
      }

      return sheets
    }

    case 'executive': {
      /*
       * Prose, not a grid. Each section becomes its own block with its
       * paragraph and the findings underneath, then the two lists an owner
       * actually acts on. A table would strip out exactly what makes this
       * report worth reading.
       */
      const sheets: Sheet[] = [{
        name: 'Executive summary',
        prose: d.sections?.[0]?.summary ?? '',
        summary: [
          { label: 'Revenue', value: inr(d.headline.revenue) },
          {
            label: 'vs last month',
            value: d.headline.revenueChange == null
              ? 'no prior month'
              : `${Number(d.headline.revenueChange) >= 0 ? '+' : ''}${d.headline.revenueChange}%`,
          },
          { label: 'Bills', value: String(d.headline.bills) },
          { label: 'Average bill', value: inr(d.headline.avgBillValue) },
          { label: 'Customers seen', value: String(d.headline.customersVisited) },
          { label: 'Came back', value: `${d.headline.repeatRate}%` },
          { label: 'Membership fees', value: inr(d.headline.membershipRevenue) },
          { label: 'Commission payable', value: inr(d.headline.commissionPayable) },
        ],
        findings: d.sections?.[0]?.findings ?? [],
        columns: [],
        rows: [],
      }]

      for (const section of (d.sections ?? []).slice(1)) {
        sheets.push({
          name: section.title,
          prose: section.summary,
          findings: section.findings,
          columns: [],
          rows: [],
        })
      }

      if (d.goingWell?.length) {
        sheets.push({
          name: 'What is going well',
          findings: d.goingWell,
          columns: [],
          rows: [],
        })
      }

      if (d.needsAttention?.length) {
        sheets.push({
          name: 'What needs attention',
          findings: d.needsAttention,
          columns: [],
          rows: [],
        })
      }

      if (d.actions?.length) {
        sheets.push({
          name: 'Recommended actions',
          note: 'In the order they would move the business most, not in the order the reports produced them.',
          columns: [
            { header: '#', key: 'priority', width: 5, align: 'right' },
            { header: 'Do this', key: 'title', width: 44 },
            { header: 'Why', key: 'detail', width: 96 },
          ],
          rows: d.actions,
        })
      }

      if (d.unavailable?.length) {
        sheets.push({
          name: 'Not included',
          note: 'Sections this summary could not compute, and why.',
          columns: [
            { header: 'Area', key: 'area', width: 24 },
            { header: 'Reason', key: 'reason', width: 96 },
          ],
          rows: d.unavailable,
        })
      }

      return sheets
    }

    case 'memberships': {
      const sheets: Sheet[] = [{
        name: 'Memberships',
        note: 'Fees collected are revenue. Service value honoured against a benefit is NOT - it is what the programme costs to run, and the customer paid for it when they joined. Service value counts every redemption including the one-time bill benefit, so it runs higher than the line-level figure on the Revenue report.',
        summary: [
          { label: 'Sold', value: String(d.summary.sold) },
          { label: 'Fee revenue', value: inr(d.summary.revenue) },
          { label: 'Active members', value: String(d.summary.activeMembers) },
          { label: 'Lapsing in 30 days', value: String(d.summary.expiringSoon) },
          { label: 'Renewals', value: `${d.summary.renewals}  (${d.summary.renewalRate}%)` },
          { label: 'Redemptions', value: String(d.summary.redemptions) },
          { label: 'Service value honoured', value: inr(d.summary.serviceValue) },
          { label: 'Commissionable value', value: inr(d.summary.commissionableValue) },
        ],
        columns: [
          { header: 'Tier', key: 'tierName', width: 14 },
          { header: 'Sold', key: 'sold', width: 9, align: 'right' },
          { header: 'Fee revenue', key: 'revenue', width: 16, money: true },
          { header: 'Share', key: 'revenueShare', width: 9, percent: true, align: 'right' },
          { header: 'Active', key: 'active', width: 9, align: 'right' },
          { header: 'Lapsing', key: 'expiringSoon', width: 10, align: 'right' },
          { header: 'Redemptions', key: 'redemptions', width: 12, align: 'right' },
          { header: 'Service value', key: 'serviceValue', width: 16, money: true },
          { header: 'Benefits used', key: 'utilisation', width: 12, percent: true, align: 'right' },
        ],
        rows: d.byTier,
      }]

      if (d.byBenefit?.length) {
        sheets.push({
          name: 'Which benefits were used',
          columns: [
            { header: 'Benefit', key: 'kindName', width: 26 },
            { header: 'Times used', key: 'count', width: 12, align: 'right' },
            { header: 'Service value', key: 'serviceValue', width: 18, money: true },
          ],
          rows: d.byBenefit,
        })
      }

      if (d.expiringSoon?.length) {
        sheets.push({
          name: 'Lapsing within 30 days',
          note: 'A renewal is the cheapest membership sale there is. This is the call list.',
          columns: [
            { header: 'Customer', key: 'customerName', width: 24 },
            { header: 'Phone', key: 'phone', width: 15 },
            { header: 'Tier', key: 'tier', width: 12 },
            { header: 'Ends', key: 'endDate', width: 14 },
            { header: 'Haircuts left', key: 'haircutsRemaining', width: 13, align: 'right' },
            { header: 'Standard left', key: 'standardPicksRemaining', width: 13, align: 'right' },
            { header: 'Premium left', key: 'premiumPicksRemaining', width: 13, align: 'right' },
          ],
          rows: d.expiringSoon,
        })
      }

      if (d.daily?.length) {
        sheets.push({
          name: 'Sales day by day',
          columns: [
            { header: 'Date', key: 'date', width: 16 },
            { header: 'Sold', key: 'sold', width: 10, align: 'right' },
            { header: 'Fee revenue', key: 'revenue', width: 18, money: true },
          ],
          rows: d.daily,
        })
      }

      return sheets
    }

    case 'franchise':
      return [{
        name: 'Branches side by side',
        note: 'There is deliberately no profitability column: rent, salaries and utilities are not in this system, so any margin here would be revenue wearing a misleading label.',
        summary: [
          { label: 'Franchise revenue', value: inr(d.totals.franchiseRevenue) },
          { label: 'Branches', value: String(d.totals.branchCount) },
          { label: 'Average per branch', value: inr(d.totals.avgRevenuePerBranch) },
          { label: 'Average bill', value: inr(d.totals.avgBillValue) },
          { label: 'Customers seen', value: String(d.totals.customers) },
          { label: 'New customers', value: String(d.totals.newCustomers) },
          { label: 'Memberships sold', value: String(d.totals.membershipsSold) },
          {
            label: 'Best branch',
            value: d.best ? `${d.best.code}  (${inr(d.best.revenue)})` : 'none',
          },
        ],
        columns: [
          { header: '#', key: 'rank', width: 5, align: 'right' },
          { header: 'Code', key: 'code', width: 9 },
          { header: 'Branch', key: 'name', width: 20 },
          { header: 'Revenue', key: 'revenue', width: 15, money: true },
          { header: 'Share', key: 'revenueShare', width: 8, percent: true, align: 'right' },
          { header: 'Growth', key: 'revenueChange', width: 9, percent: true, align: 'right' },
          { header: 'Bills', key: 'bills', width: 8, align: 'right' },
          { header: 'Avg bill', key: 'avgBillValue', width: 13, money: true },
          { header: 'Customers', key: 'customers', width: 10, align: 'right' },
          { header: 'New', key: 'newCustomers', width: 8, align: 'right' },
          { header: 'Repeat', key: 'repeatRate', width: 9, percent: true, align: 'right' },
          { header: 'Memberships', key: 'membershipsSold', width: 12, align: 'right' },
          { header: 'Staff', key: 'headcount', width: 8, align: 'right' },
          { header: 'Low stock', key: 'lowStock', width: 10, align: 'right' },
          { header: 'Rating', key: 'averageRating', width: 9, align: 'right' },
          { header: 'Goal %', key: 'goalPercent', width: 9, align: 'right' },
        ],
        rows: d.branches,
      }]

    case 'experience': {
      const sheets: Sheet[] = [{
        name: 'Customer experience',
        note: d.connected
          ? undefined
          : 'Google Business Profile is not connected yet, so there is nothing to measure here. That is not the same as nothing to worry about.',
        summary: [
          { label: 'Average rating', value: String(d.summary.averageRating) },
          {
            label: 'vs last month',
            value: d.summary.ratingChange == null
              ? 'no prior month'
              : `${Number(d.summary.ratingChange) >= 0 ? '+' : ''}${d.summary.ratingChange}`,
          },
          { label: 'Reviews', value: String(d.summary.reviews) },
          { label: 'Four stars or better', value: `${d.summary.positive}  (${d.summary.positiveRate}%)` },
          { label: 'Two stars or below', value: String(d.summary.negative) },
          { label: 'Replied', value: `${d.summary.replied}  (${d.summary.responseRate}%)` },
          { label: 'Awaiting a reply', value: String(d.summary.awaitingReply) },
          { label: 'Branches linked', value: `${d.coverage.linked} of ${d.coverage.branches}` },
        ],
        columns: [
          { header: 'Code', key: 'branchCode', width: 10 },
          { header: 'Branch', key: 'branchName', width: 24 },
          { header: 'Rating', key: 'averageRating', width: 10, align: 'right' },
          { header: 'Last month', key: 'previousRating', width: 12, align: 'right' },
          { header: 'Change', key: 'ratingChange', width: 10, align: 'right' },
          { header: 'Reviews', key: 'reviews', width: 10, align: 'right' },
          { header: 'Positive', key: 'positive', width: 10, align: 'right' },
          { header: 'Negative', key: 'negative', width: 10, align: 'right' },
          { header: 'Replied', key: 'responseRate', width: 10, percent: true, align: 'right' },
        ],
        rows: d.branches,
      }]

      if (d.trend?.length) {
        sheets.push({
          name: 'Rating month by month',
          columns: [
            { header: 'Month', key: 'month', width: 14 },
            { header: 'Reviews', key: 'reviews', width: 10, align: 'right' },
            { header: 'Average rating', key: 'averageRating', width: 16, align: 'right' },
          ],
          rows: d.trend,
        })
      }

      return sheets
    }

    case 'branches':
      return [{
        name: 'Branches',
        summary: [
          { label: 'Franchise revenue', value: inr(d.totals.franchiseRevenue) },
          { label: 'Branches', value: String(d.totals.branchCount) },
        ],
        columns: [
          { header: 'Code', key: 'code', width: 10 },
          { header: 'Branch', key: 'name', width: 24 },
          { header: 'Revenue', key: 'revenue', width: 18, money: true },
          { header: 'Share', key: 'share', width: 9, percent: true, align: 'right' },
          { header: 'Goal', key: 'goal', width: 16, money: true },
          { header: 'Goal %', key: 'goalPercent', width: 10, align: 'right' },
          { header: 'Bills', key: 'bills', width: 9, align: 'right' },
          { header: 'Avg bill', key: 'avgBillValue', width: 14, money: true },
          { header: 'Discounts', key: 'discounts', width: 15, money: true },
        ],
        rows: d.branches,
      }]
  }
}

/** Every report carries these now; older shapes simply have none. */
function insightsOf(data: ReportData): Insight[] {
  const list = (data as { insights?: Insight[] }).insights
  return Array.isArray(list) ? list : []
}

const TITLE: Record<ReportKind, string> = {
  executive: 'Executive summary',
  revenue: 'Revenue',
  services: 'Service performance',
  staff: 'Staff performance',
  customers: 'Customer analytics',
  inventory: 'Inventory',
  memberships: 'Memberships',
  branches: 'Branch comparison',
  franchise: 'Franchise comparison',
  experience: 'Customer experience',
}

// =========================================================================
//  EXCEL
// =========================================================================

export async function toExcel(
  kind: ReportKind, label: string, data: ReportData,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Vylaura'
  wb.created = new Date()

  const insights = insightsOf(data)

  /**
   * The findings get their own sheet rather than being crammed above the first
   * table. An accountant opening this wants the numbers; an owner wants the
   * conclusions, and a named tab is how each finds theirs immediately.
   */
  if (insights.length > 0) {
    const ws = wb.addWorksheet('Summary')
    ws.getColumn(1).width = 14
    ws.getColumn(2).width = 62
    ws.getColumn(3).width = 96

    ws.mergeCells(1, 1, 1, 3)
    const title = ws.getCell(1, 1)
    title.value = `${TITLE[kind]} - ${label}`
    title.font = { bold: true, size: 16, color: { argb: XL_GOLD } }
    ws.getRow(1).height = 26

    ws.mergeCells(2, 1, 2, 3)
    const sub = ws.getCell(2, 1)
    sub.value = 'What this month says'
    sub.font = { italic: true, size: 10, color: { argb: XL_MUTED } }

    let row = 4
    const header = ws.getRow(row)
    for (const [i, text] of ['', 'FINDING', 'DETAIL'].entries()) {
      const cell = header.getCell(i + 1)
      cell.value = text
      cell.font = { bold: true, size: 9, color: { argb: 'FFFFFFFF' } }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL_BAND } }
    }
    row += 1

    for (const insight of insights) {
      const r = ws.getRow(row)
      r.getCell(1).value = TONE_LABEL[insight.tone]
      r.getCell(1).font = { bold: true, size: 9, color: { argb: XL_GOLD } }
      r.getCell(2).value = insight.title
      r.getCell(2).font = { bold: true, color: { argb: XL_INK } }
      r.getCell(3).value = insight.detail
      r.getCell(3).alignment = { wrapText: true, vertical: 'top' }
      r.height = 30
      if (row % 2 === 0) {
        for (let c = 1; c <= 3; c++) {
          r.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL_ZEBRA } }
        }
      }
      row += 1
    }
  }

  for (const sheet of toSheets(kind, data)) {
    // Excel caps a tab name at 31 characters and rejects several punctuation
    // marks. The sheet names here are written for a human, so they are trimmed
    // rather than constrained at the source.
    const ws = wb.addWorksheet(sheet.name.replace(/[*?:/\\[\]]/g, ' ').slice(0, 31))
    let row = 1

    const lastColumn = Math.max(sheet.columns.length, 3)

    ws.mergeCells(row, 1, row, lastColumn)
    const title = ws.getCell(row, 1)
    title.value = `${sheet.name} - ${label}`
    title.font = { bold: true, size: 14, color: { argb: XL_GOLD } }
    ws.getRow(row).height = 22
    row += 1

    if (sheet.note) {
      ws.mergeCells(row, 1, row, lastColumn)
      const note = ws.getCell(row, 1)
      note.value = sheet.note
      note.font = { italic: true, size: 9, color: { argb: XL_MUTED } }
      note.alignment = { wrapText: true }
      row += 1
    }

    /* A written section rather than a grid - see Sheet.prose. */
    if (sheet.prose) {
      ws.mergeCells(row, 1, row, lastColumn)
      const prose = ws.getCell(row, 1)
      prose.value = sheet.prose
      prose.alignment = { wrapText: true, vertical: 'top' }
      ws.getRow(row).height = 58
      row += 2
    }

    for (const finding of sheet.findings ?? []) {
      ws.getCell(row, 1).value = TONE_LABEL[finding.tone]
      ws.getCell(row, 1).font = { bold: true, size: 9, color: { argb: XL_GOLD } }
      ws.mergeCells(row, 2, row, Math.max(lastColumn, 3))
      const body = ws.getCell(row, 2)
      body.value = `${finding.title}. ${finding.detail}`
      body.alignment = { wrapText: true, vertical: 'top' }
      ws.getRow(row).height = 30
      row += 1
    }
    if (sheet.findings?.length) row += 1

    row += 1

    if (sheet.summary?.length) {
      for (const s of sheet.summary) {
        ws.getCell(row, 1).value = s.label
        ws.getCell(row, 1).font = { bold: true, color: { argb: XL_INK } }
        ws.getCell(row, 1).fill = {
          type: 'pattern', pattern: 'solid', fgColor: { argb: XL_SOFT },
        }
        ws.getCell(row, 2).value = s.value
        row += 1
      }
      row += 1
    }

    if (sheet.columns.length === 0) continue

    const headerRowIndex = row
    const headerRow = ws.getRow(row)
    headerRow.height = 18
    sheet.columns.forEach((c, i) => {
      const cell = headerRow.getCell(i + 1)
      cell.value = c.header
      cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL_BAND } }
      cell.alignment = {
        horizontal: c.align === 'right' || c.money ? 'right' : 'left',
      }
      ws.getColumn(i + 1).width = (c.width ?? 16) + 2
    })
    headerRow.commit()
    row += 1

    for (const [index, r] of sheet.rows.entries()) {
      const dataRow = ws.getRow(row)
      sheet.columns.forEach((c, i) => {
        const raw = r[c.key]
        const cell = dataRow.getCell(i + 1)
        // Money arrives as a string so no precision is lost in transit; Excel
        // wants a real number to sum and format it.
        if (c.money && raw != null) {
          cell.value = Number(raw)
          cell.numFmt = '#,##0.00'
        } else if (c.percent && raw != null) {
          cell.value = Number(raw) / 100
          cell.numFmt = '0.0%'
        } else {
          cell.value = (raw ?? '') as ExcelJS.CellValue
        }
        if (c.align === 'right') cell.alignment = { horizontal: 'right' }
        if (index % 2 === 1) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL_ZEBRA } }
        }
      })
      dataRow.commit()
      row += 1
    }

    if (sheet.rows.length > 0) {
      ws.autoFilter = {
        from: { row: headerRowIndex, column: 1 },
        to: { row: row - 1, column: sheet.columns.length },
      }
      // The header stays put while an owner scrolls a long list.
      ws.views = [{ state: 'frozen', ySplit: headerRowIndex }]
    }
  }

  const buffer = await wb.xlsx.writeBuffer()
  return Buffer.from(buffer)
}

// =========================================================================
//  PDF
// =========================================================================

const PAGE_W = 842
const PAGE_H = 595
const LEFT = 44
const RIGHT = PAGE_W - 44
const WIDTH = RIGHT - LEFT
const CONTENT_TOP = 96
const FOOTER_Y = PAGE_H - 44
const BOTTOM_LIMIT = FOOTER_Y - 24

/**
 * A report somebody is happy to forward.
 *
 * The order is deliberate and is the whole design: the masthead says whose
 * salon and which month, the findings say what the month meant, the tiles give
 * the headline numbers, and only then does the detail start. Somebody who
 * reads the first half page has already got the point.
 *
 * Laid out as ink on paper rather than as the app's dark theme - a dark report
 * is unreadable printed and drains a cartridge. The gold carries the brand.
 */
export function toPdf(
  kind: ReportKind, label: string, franchiseName: string, data: ReportData,
): PDFKit.PDFDocument {
  const doc = new PDFDocument({
    size: 'A4', layout: 'landscape', margin: 44, autoFirstPage: false,
  })

  let page = 0

  const rule = (y: number, colour = HAIRLINE, thickness = 0.6) => {
    doc.moveTo(LEFT, y).lineTo(RIGHT, y)
      .strokeColor(colour).lineWidth(thickness).stroke()
  }

  /**
   * Runs on every page. Page one gets the masthead; the rest get a slim rail.
   *
   * The bottom margin is dropped for the duration. A footer sits BELOW the
   * text area by definition, and PDFKit reacts to text past the margin by
   * starting a new page - which fires this handler again, forever. Restoring
   * the margin afterwards keeps normal content wrapping exactly as it was.
   */
  doc.on('pageAdded', () => {
    page += 1

    const bottomMargin = doc.page.margins.bottom
    doc.page.margins.bottom = 0

    doc.rect(0, 0, PAGE_W, 5).fill(GOLD)

    if (page === 1) {
      doc.fillColor(GOLD).font('Times-Bold').fontSize(26)
        .text(franchiseName.toUpperCase(), LEFT, 34, {
          width: WIDTH, characterSpacing: 2.4,
        })

      doc.fillColor(INK).font('Helvetica-Bold').fontSize(11)
        .text(TITLE[kind].toUpperCase(), LEFT, 68, { characterSpacing: 2 })

      doc.fillColor(MUTED).font('Helvetica').fontSize(10)
        .text(label, LEFT, 68, { width: WIDTH, align: 'right' })

      rule(86, GOLD_HAIR, 1)
    } else {
      doc.fillColor(MUTED).font('Helvetica').fontSize(8)
        .text(`${franchiseName.toUpperCase()}  ·  ${TITLE[kind].toUpperCase()}  ·  ${label.toUpperCase()}`,
          LEFT, 40, { characterSpacing: 1 })
      rule(58, GOLD_HAIR, 0.8)
    }

    rule(FOOTER_Y, HAIRLINE, 0.6)
    doc.fillColor(MUTED).font('Helvetica').fontSize(7.5)
      .text('Generated by Vylaura. Voided bills are excluded throughout.',
        LEFT, FOOTER_Y + 8, { width: WIDTH * 0.7 })
    doc.fillColor(MUTED).font('Helvetica').fontSize(7.5)
      .text(`Page ${page}`, LEFT, FOOTER_Y + 8, { width: WIDTH, align: 'right' })

    doc.page.margins.bottom = bottomMargin
    doc.y = page === 1 ? CONTENT_TOP : 74
  })

  /** Starts a fresh page when `needed` points will not fit above the footer. */
  const ensure = (needed: number) => {
    if (doc.y + needed > BOTTOM_LIMIT) doc.addPage()
  }

  doc.addPage()

  /**
    * One finding, as a soft panel with a coloured rail down its left edge.
    *
    * `onContinue` reprints whatever heading these findings sit under when the
    * list spills onto another page. Without it a reader turning the page finds
    * a run of unattributed panels and no idea which section they belong to.
    */
  const drawFindings = (list: Insight[], onContinue?: () => void) => {
    for (const insight of list) {
      const detailHeight = doc.font('Helvetica').fontSize(8.5)
        .heightOfString(insight.detail, { width: WIDTH - 108 })
      const blockHeight = Math.max(detailHeight + 26, 40)

      const before = page
      ensure(blockHeight + 6)
      if (page !== before) onContinue?.()

      const top = doc.y

      doc.rect(LEFT, top, WIDTH, blockHeight).fill(GOLD_SOFT)
      // A colour rail rather than a bullet: it survives a black and white
      // print as a shade, where a coloured dot just disappears.
      doc.rect(LEFT, top, 3, blockHeight).fill(TONE_COLOUR[insight.tone])

      doc.fillColor(TONE_COLOUR[insight.tone]).font('Helvetica-Bold').fontSize(6.8)
        .text(TONE_LABEL[insight.tone], LEFT + 14, top + 11, {
          width: 74, characterSpacing: 1.2,
        })

      doc.fillColor(INK).font('Helvetica-Bold').fontSize(9.5)
        .text(insight.title, LEFT + 94, top + 9, { width: WIDTH - 108 })

      doc.fillColor(BODY).font('Helvetica').fontSize(8.5)
        .text(insight.detail, LEFT + 94, doc.y + 1, { width: WIDTH - 108 })

      doc.y = top + blockHeight + 7
    }
  }

  // ---- findings ----------------------------------------------------------
  /*
   * The Executive Summary carries its findings inside each section, so a
   * masthead block here would print the same panels twice on page one.
   */
  const insights = kind === 'executive' ? [] : insightsOf(data)

  if (insights.length > 0) {
    const findingsHeading = (continued = false) => {
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(9)
        .text(`WHAT THIS MONTH SAYS${continued ? ' (CONTINUED)' : ''}`, LEFT, doc.y, {
          characterSpacing: 1.6,
        })
      doc.y += 8
    }

    findingsHeading()
    drawFindings(insights, () => findingsHeading(true))
    doc.y += 6
  }

  // ---- sheets ------------------------------------------------------------
  for (const sheet of toSheets(kind, data)) {
    ensure(120)

    /**
      * Reprinted whenever the table spills onto another page. Without it a
      * reader turning the page finds a bare grid of numbers with nothing
      * saying what they are.
      */
    const drawSheetTitle = (continued = false) => {
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(13)
        .text(continued ? `${sheet.name} (continued)` : sheet.name, LEFT, doc.y)
      doc.y += 2
    }

    drawSheetTitle()

    if (sheet.note) {
      doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(8)
        .text(sheet.note, LEFT, doc.y, { width: WIDTH * 0.78 })
      doc.y += 2
    }
    doc.y += 6

    /* A written section rather than a grid - see Sheet.prose. */
    if (sheet.prose) {
      const height = doc.font('Helvetica').fontSize(9.5)
        .heightOfString(sheet.prose, { width: WIDTH, lineGap: 1.5 })
      ensure(height + 10)
      doc.fillColor(BODY).font('Helvetica').fontSize(9.5)
        .text(sheet.prose, LEFT, doc.y, { width: WIDTH, lineGap: 1.5 })
      doc.y += 12
    }

    // KPI tiles. Four to a row, wrapping.
    if (sheet.summary?.length) {
      const perRow = 4
      const gap = 10
      const tileW = (WIDTH - gap * (perRow - 1)) / perRow
      const tileH = 40

      for (let i = 0; i < sheet.summary.length; i += perRow) {
        const slice = sheet.summary.slice(i, i + perRow)
        ensure(tileH + 8)
        const top = doc.y

        slice.forEach((s, j) => {
          const x = LEFT + j * (tileW + gap)
          doc.rect(x, top, tileW, tileH).fill('#FFFFFF')
          doc.rect(x, top, tileW, tileH).strokeColor(GOLD_HAIR).lineWidth(0.7).stroke()

          doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(6.4)
            .text(s.label.toUpperCase(), x + 10, top + 9, {
              width: tileW - 20, characterSpacing: 1, ellipsis: true, lineBreak: false,
            })
          doc.fillColor(INK).font('Helvetica-Bold').fontSize(11)
            .text(s.value, x + 10, top + 21, {
              width: tileW - 20, ellipsis: true, lineBreak: false,
            })
        })

        doc.y = top + tileH + 8
      }
      doc.y += 4
    }

    if (sheet.findings?.length) {
      drawFindings(sheet.findings, () => {
        drawSheetTitle(true)
        doc.y += 6
      })
      doc.y += 6
    }

    if (sheet.rows.length === 0) {
      // Only actually empty when there was no prose and no findings either -
      // an Executive Summary section is all narrative and no table.
      if (!sheet.prose && !sheet.findings?.length && !sheet.summary?.length) {
        doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(9)
          .text('Nothing to report for this month.', LEFT, doc.y)
        doc.y += 22
      } else {
        doc.y += 6
      }
      continue
    }

    if (sheet.columns.length === 0) continue

    // Proportional columns, so a name column is not the width of a quantity.
    const weightTotal = sheet.columns.reduce((sum, c) => sum + (c.width ?? 16), 0)
    const widths = sheet.columns.map((c) => ((c.width ?? 16) / weightTotal) * WIDTH)
    const xOf = (i: number) => LEFT + widths.slice(0, i).reduce((a, b) => a + b, 0)

    const headerBand = () => {
      const top = doc.y
      doc.rect(LEFT, top, WIDTH, 19).fill(BAND)
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7)
      sheet.columns.forEach((c, i) => {
        doc.text(c.header.toUpperCase(), xOf(i) + 7, top + 6.5, {
          width: widths[i]! - 14,
          // Money is right-aligned in the cells, so its header has to be too -
          // a left-aligned "REVENUE" over right-aligned figures reads as a
          // column that has slipped.
          align: c.align === 'right' || c.money ? 'right' : 'left',
          characterSpacing: 0.9,
          ellipsis: true,
          lineBreak: false,
        })
      })
      doc.y = top + 19
    }

    const pageBeforeTable = page
    ensure(60)
    if (page !== pageBeforeTable) {
      drawSheetTitle(true)
      doc.y += 6
    }
    headerBand()

    // A PDF is for reading, not for analysis - cap it and point the reader at
    // the spreadsheet for the full list.
    const shown = sheet.rows.slice(0, 24)
    const rowH = 16

    shown.forEach((r, index) => {
      if (doc.y + rowH > BOTTOM_LIMIT) {
        doc.addPage()
        drawSheetTitle(true)
        doc.y += 6
        headerBand()
      }
      const top = doc.y

      if (index % 2 === 1) doc.rect(LEFT, top, WIDTH, rowH).fill(ZEBRA)

      doc.font('Helvetica').fontSize(8.5)
      sheet.columns.forEach((c, i) => {
        doc.fillColor(c.money ? INK : BODY)
        doc.text(cellText(c, r[c.key]), xOf(i) + 7, top + 4.5, {
          width: widths[i]! - 14,
          align: c.align === 'right' || c.money ? 'right' : 'left',
          ellipsis: true,
          lineBreak: false,
        })
      })

      doc.y = top + rowH
      rule(doc.y, HAIRLINE, 0.4)
    })

    if (sheet.rows.length > shown.length) {
      doc.y += 5
      doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(8)
        .text(`${sheet.rows.length - shown.length} more not shown. Export to Excel for the full list.`,
          LEFT, doc.y)
      doc.y += 12
    }

    doc.y += 16
  }

  doc.end()
  return doc
}
