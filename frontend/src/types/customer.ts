import type { MembershipTier } from "./membership";

export type Gender = "male" | "female";

/**
 * How often somebody comes in, and nothing more.
 *
 * There is no "vip". Value is expressed by the MEMBERSHIP TIER a customer
 * holds - that is what a receptionist can act on, and a visit count never said
 * it usefully. The database enum still carries the retired member, but the API
 * maps it to "regular" before it leaves the server.
 */
export type CustomerCategory = "new" | "regular";

/**
 * A live membership as the customer screens need it.
 *
 * No discountPercent - a membership is a set of BENEFITS now, so what matters
 * is the tier and what is left of it.
 */
export type CustomerMembership = {
  id: string;
  planName: string;
  tier: MembershipTier;
  status: "active" | "expired" | "cancelled";
  startDate: string;
  endDate: string;
  haircutsRemaining: number;
  standardPicksRemaining: number;
  premiumPicksRemaining: number;
  billDiscountUsed: boolean;
  /** The TIER's one-time bill benefit. "0.00" on tiers that never had one. */
  billDiscountAmount: string;
};

export type Customer = {
  id: string;
  name: string;
  phone: string;
  gender: Gender;
  /**
   * category and isActive are INDEPENDENT. A customer who kept coming back and
   * then stopped is { category: "regular", isActive: false } - and that person
   * is exactly who a win-back campaign should target, so the two fields must
   * stay separate rather than collapsing into one state.
   */
  category: CustomerCategory;
  isActive: boolean;
  totalVisits: number;
  totalSpent: string;
  /**
   * What this customer has handed over in TIPS, all time.
   *
   * Kept apart from totalSpent, which is what they paid the salon. A tip went
   * to a stylist's pocket, so folding it in would overstate every
   * customer-value figure with money the business never took.
   */
  tipsGiven: string;
  lastVisitAt: string | null;
  /**
   * Whether a marketing campaign may reach this person.
   *
   * "unknown" is the default and means NOT reachable: Meta requires the sender
   * to hold evidence of an affirmative opt-in, and giving a phone number at the
   * counter is explicitly not that. Derived server-side from the opt-in and
   * opt-out timestamps, so it cannot disagree with the audience filter.
   */
  marketingStatus: "unknown" | "opted_in" | "opted_out";
  hasMembership: boolean;
  /**
   * WHICH tier they hold, null if none. This is what the Segment column shows -
   * "Member" on its own tells a receptionist nothing they can act on, whereas
   * Royal and Silver carry very different benefits.
   */
  membershipTier: MembershipTier | null;
  membershipEndsOn: string | null;
  /** Held one and let it lapse. The renewal conversation. */
  isPastMember: boolean;
};

/** GET /customers/lookup adds the active membership to the base shape. */
export type CustomerLookup = Customer & {
  membership: CustomerMembership | null;
};

export type CustomerVisit = {
  invoiceId: string;
  invoiceNumber: string;
  date: string;
  amount: string;
  branchName: string;
  services: string[];
  staff: string[];
};

/** GET /customers/:id */
export type CustomerDetail = Customer & {
  membership: CustomerMembership | null;
  visits: CustomerVisit[];
};

/**
 * GET /customers/stats
 *
 * `new` and `newThisMonth` are different questions and both matter:
 * `new` counts customers whose CATEGORY is "new" (first visit, not yet
 * regular), while `newThisMonth` counts customers ACQUIRED this month.
 */
export type CustomerStats = {
  total: number;
  new: number;
  newThisMonth: number;
  regular: number;
  inactive: number;
  /** Membership standing - a third axis, independent of category and isActive. */
  members: number;
  pastMembers: number;
};
