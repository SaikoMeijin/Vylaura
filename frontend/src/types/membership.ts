export type MembershipStatus = "active" | "expired" | "cancelled";

/** Ascending by value. Gold is the intended volume seller, Royal the premium. */
export type MembershipTier = "silver" | "gold" | "royal";

/** What a single redemption spent. */
export type BenefitKind = "haircut" | "standard" | "premium" | "bill_discount";

/**
 * GET /memberships/plans
 *
 * There is NO discountPercent. A membership grants ALLOWANCES: a redemption
 * covers up to the allowance for that benefit and the customer pays the
 * difference. That is the whole model - if a percentage ever reappears here,
 * something has been undone.
 *
 * Tier, price, duration and the benefit counts are the client's locked
 * specification and are seeded server-side; only the allowances and isActive
 * can be changed through the API.
 */
export type MembershipPlan = {
  id: string;
  tier: MembershipTier;
  name: string;
  price: string;
  /** Days, not months. Every tier is 60. */
  durationDays: number;

  freeHaircuts: number;
  standardPicks: number;
  premiumPicks: number;

  /** What one redemption covers. Anything above it is paid by the customer. */
  haircutAllowance: string;
  standardAllowance: string;
  premiumAllowance: string;

  /** Royal only: a one-time flat amount off a single qualifying bill. "0" elsewhere. */
  billDiscountAmount: string;
  billDiscountMinTotal: string;

  /**
   * A flat percentage off, INSTEAD of the allowance model.
   *
   * "0.00" on every tier the product ships with, and zero keeps the allowance
   * behaviour exactly as it was. Above zero it takes precedence: the one-time
   * bill discount is ignored and rule discounts do not stack on top.
   */
  discountPercent: string;

  /** Gold. Drives the MOST POPULAR flag on the tier cards. */
  isMostPopular: boolean;
  isActive: boolean;
  activeMembers: number;
};

/** What is left of a live membership. */
export type MembershipBalance = {
  haircutsRemaining: number;
  standardPicksRemaining: number;
  premiumPicksRemaining: number;
  billDiscountUsed: boolean;
};

/**
 * The TIER's one-time bill benefit, carried alongside a membership so a screen
 * can tell "not used yet" apart from "this tier never had one". Only Royal
 * carries it; it is "0.00" everywhere else.
 */
export type WithBillBenefit = { billDiscountAmount: string };

/** GET /memberships */
export type MembershipRecord = MembershipBalance & WithBillBenefit & {
  id: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  planName: string;
  tier: MembershipTier;
  status: MembershipStatus;
  startDate: string;
  endDate: string;
  branchId: string;
};

/** POST /memberships - what an off-bill sale returns. */
export type SoldMembership = MembershipBalance & {
  id: string;
  tier: MembershipTier;
  planName: string;
  price: string;
  startDate: string;
  endDate: string;
  status: MembershipStatus;
};

/** GET /memberships/:id/redemptions - what this member has actually spent. */
export type MembershipRedemption = {
  id: string;
  kind: BenefitKind;
  amount: string;
  /** null for the bill-level benefit, which belongs to no single service. */
  serviceName: string | null;
  invoiceId: string;
  createdAt: string;
};

/**
 * PATCH /memberships/plans/:id
 *
 * An owner may change anything about a tier except which tier it is. `tier` is
 * absent on purpose: it is the row's identity and drives the badge on every
 * screen, so re-pointing Gold at Silver would relabel every membership already
 * sold under it.
 *
 * Editing a tier never affects existing members - their benefit counts were
 * copied onto the membership at purchase.
 */
export type PlanPatch = {
  name?: string;
  price?: string;
  durationDays?: number;
  freeHaircuts?: number;
  standardPicks?: number;
  premiumPicks?: number;
  haircutAllowance?: string;
  standardAllowance?: string;
  premiumAllowance?: string;
  /** Set both to zero to remove the one-time bill benefit from a tier. */
  billDiscountAmount?: string;
  billDiscountMinTotal?: string;
  /** Above zero replaces the allowance model for this tier. See MembershipPlan. */
  discountPercent?: string;
  isMostPopular?: boolean;
  isActive?: boolean;
};

export const TIER_LABEL: Record<MembershipTier, string> = {
  silver: "Silver",
  gold: "Gold",
  royal: "Royal",
};

/**
 * Tier styling, kept in one place so a Royal badge looks the same on the
 * customer list, the billing screen and the memberships page.
 */
export const TIER_STYLE: Record<MembershipTier, string> = {
  silver: "border-[#9aa3ad]/50 bg-[#20242a] text-[#c8cdd4]",
  gold: "border-gold/45 bg-gold-wash text-gold",
  royal: "border-[#a06cd5]/50 bg-[#241b30] text-[#c9a4f0]",
};
