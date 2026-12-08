import type { PaymentMethod } from "./billing";

/** red <30% · amber 30-70 · green 70-100 · gold >100. Decided by the SERVER. */
export type GoalStatus = "red" | "amber" | "green" | "gold";

export type Goal = {
  target: string;
  current: string;
  /** One decimal place, e.g. 57.5. */
  percent: number;
  status: GoalStatus;
};

export type TrendPoint = { date: string; amount: string };
export type TopService = { name: string; count: number; revenue: string };

/** GET /dashboard/owner */
export type OwnerDashboard = {
  branch: { id: string; name: string; code: string };
  goal: Goal;
  kpis: {
    revenueToday: string;
    billsToday: number;
    revenueThisMonth: string;
    billsThisMonth: number;
    newCustomersThisMonth: number;
    avgBillValue: string;
    activeStaff: number;
  };
  revenueTrend: TrendPoint[];
  topServices: TopService[];
};

export type BranchGoalRow = {
  branchId: string;
  name: string;
  code: string;
  bills: number;
  goal: Goal;
};

/**
 * GET /dashboard/super-owner
 *
 * `branches` arrives sorted LOWEST PERCENT FIRST - the branch needing
 * attention is meant to be at the top. Never re-sort it by name or revenue.
 */
export type SuperOwnerDashboard = {
  branches: BranchGoalRow[];
  kpis: {
    franchiseRevenue: string;
    totalBranches: number;
    totalCustomers: number;
    newCustomersThisMonth: number;
    totalStaff: number;
    avgBillValue: string;
    branchesNeedingAttention: number;
  };
  topBranch: { code: string; name: string; percent: number } | null;
  revenueTrend: TrendPoint[];
  topServices: TopService[];
};

/** GET /dashboard/receptionist - today's counter only, no analytics. */
export type ReceptionistDashboard = {
  today: { bills: number; revenue: string; avgBillValue: string };
  recentBills: {
    id: string;
    invoiceNumber: string;
    /** Already defaulted to "Walk-in" by the server for anonymous bills. */
    customerName: string;
    totalAmount: string;
    paymentMethod: PaymentMethod;
    createdAt: string;
    /** Joined since G2 - no per-row fetch needed. */
    services: string[];
    staffNames: string[];
  }[];
};

/** One day on the footfall graph. Quiet days are present at zero. */
export type FootfallDay = {
  /** YYYY-MM-DD in salon time. */
  date: string;
  /**
   * Completed bills that day. A VISIT, not a distinct person: somebody who
   * comes twice is two visits, and it is the only measure that can count an
   * anonymous walk-in at all.
   */
  visits: number;
  /** Distinct named customers, so the walk-in share is visible. */
  customers: number;
  walkIns: number;
};

/** GET /dashboard/footfall - a TRAILING window, not a calendar one. */
export type Footfall = {
  period: "week" | "month";
  from: string;
  to: string;
  /** People in today, so far. The headline. */
  today: number;
  series: FootfallDay[];
  totals: {
    visits: number;
    walkIns: number;
    /** One decimal, e.g. "12.3". */
    dailyAverage: string;
    /** Null when nobody came in during the whole window. */
    busiestDate: string | null;
    busiestVisits: number;
  };
};
