export type ReportKind =
  | "executive"
  | "revenue"
  | "services"
  | "staff"
  | "customers"
  | "inventory"
  | "memberships"
  | "branches"
  | "franchise"
  | "experience";

export type ReportPeriod = { year: number; month: number };

/**
 * One finding, derived server-side.
 *
 * The screen, the PDF and the spreadsheet all render the same list, so they
 * cannot disagree about what the month meant.
 *
 * `good` - worth knowing, nothing to do.
 * `watch` - a trend that will cost money if it continues.
 * `action` - something specific the owner can change this week.
 */
export type InsightTone = "good" | "watch" | "action";

export type Insight = {
  tone: InsightTone;
  title: string;
  detail: string;
};

/** One day of the week, averaged over how many of them the month held. */
export type WeekdayRow = {
  /** 0 = Sunday, matching the discount rule's daysOfWeek. */
  day: number;
  dayName: string;
  revenue: string;
  bills: number;
  occurrences: number;
  avgPerDay: string;
};

/** GET /reports/revenue?format=json */
export type RevenueReport = {
  period: ReportPeriod;
  /** e.g. "August 2026" - built server-side, safe to print as-is. */
  label: string;
  summary: {
    revenue: string;
    discounts: string;
    subtotal: string;
    bills: number;
    cash: string;
    upi: string;
    card: string;
    avgBillValue: string;
    serviceRevenue: string;
    productRevenue: string;
    /** Plan fees. Kept apart from services - they bought no stylist time. */
    membershipRevenue: string;
    /** Service value honoured under an allowance. Not a discount. */
    benefitsGiven: string;
    billsWithBenefit: number;
    /** Percentage of subtotal given away, e.g. "12.4". */
    discountRate: string;
    serviceShare: string;
    productShare: string;
    membershipShare: string;
    cashShare: string;
    upiShare: string;
    cardShare: string;
  };
  /**
   * The previous month, for scale. The `*Change` fields are null when there is
   * no prior month - a first month would otherwise report "+100%" growth.
   */
  comparison: {
    period: ReportPeriod;
    label: string;
    revenue: string;
    bills: number;
    avgBillValue: string;
    revenueChange: string | null;
    billsChange: string | null;
    avgBillChange: string | null;
  };
  daily: { date: string; revenue: string; bills: number }[];
  bestDay: { date: string; revenue: string } | null;
  byWeekday: WeekdayRow[];
  busiestDay: WeekdayRow | null;
  quietestDay: WeekdayRow | null;
  insights: Insight[];
};
