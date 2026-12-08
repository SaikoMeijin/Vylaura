export type Staff = {
  id: string;
  name: string;
  phone: string | null;
  branchId: string;
  /** The RATE, e.g. "5.00" = 5% of a line. Not an amount. */
  commissionRate: string;
  isActive: boolean;
  /** Barbers without a login are normal - staff is separate from app_user. */
  hasLogin: boolean;

  /*
   * What this person did in the year/month the list was asked for. Same
   * figures as /staff/leaderboard, to the paisa - the server computes both
   * from one code path so the payout sheet and the board can never disagree.
   * Someone who billed nothing comes back at "0.00", not omitted.
   */
  serviceRevenue: string;
  productSales: string;
  totalRevenue: string;
  clientsServed: number;
  /** RUPEES OWED for the month. This is what the owner pays out. */
  commissionEarned: string;
  /**
   * Tips taken in the month. NOT owed by the salon - the customer already
   * handed this over. Shown beside commission so an owner can see what
   * somebody actually took home, and deliberately never added to it.
   */
  tipsEarned: string;
};

/** GET /staff/active - the billing screen's staff selector. */
export type StaffOption = { id: string; name: string };

/**
 * GET /staff/leaderboard - ranked on serviceRevenue + productSales.
 *
 * There is no rating or reward-points field; both were cut from the product.
 * A Staff user receives only their own row.
 */
export type LeaderboardRow = {
  rank: number;
  staffId: string;
  staffName: string;
  branchId: string;
  serviceRevenue: string;
  productSales: string;
  totalRevenue: string;
  clientsServed: number;
  commissionEarned: string;
};

/**
 * One row of GET /staff/:id/services - a service this person has performed,
 * with how often and what it brought in.
 *
 * `revenue` is a PERFORMANCE figure and matches the roster and the
 * leaderboard: membership allowances are added back at full price, because
 * the stylist did the same work whether or not the customer had already paid
 * for it through a plan. /reports keeps the net figure. Voided bills are
 * excluded from both.
 */
export type StaffServiceRow = {
  itemType: "service" | "product" | "combo" | "membership";
  /** Null on a membership line, which has no service behind it. */
  serviceId: string | null;
  /** Named from the catalogue where it still exists, else the line snapshot. */
  name: string;
  /** Total quantity performed - not the number of bills. */
  times: number;
  /** Distinct invoices this appeared on. */
  bills: number;
  revenue: string;
  commission: string;
  /** Tips taken on this service. Not revenue, and not owed by the salon. */
  tips: string;
  lastPerformedAt: string;
};

/** GET /staff/:id/services. `period` is null when the answer is all time. */
export type StaffServices = {
  staff: { id: string; name: string };
  /**
   * What the answer covers: one day, one month, or all time (null). Echoed
   * back so the screen can label itself without re-deriving what it asked.
   */
  period: { year: number; month: number } | { date: string } | null;
  rows: StaffServiceRow[];
  totals: {
    /** How many DIFFERENT services, not how many times. */
    services: number;
    times: number;
    revenue: string;
    commission: string;
    tips: string;
  };
};
