export type BranchSettings = {
  monthlyRevenueGoal: number;
  lowStockThresholdDefault: number;
  /** Marketing messages allowed per calendar month, in salon time. */
  whatsappMonthlyMarketingCap: number;
  operatingHours: { open: string; close: string };
  /** Drawn on the invoice PDF, and used for on-screen branding. */
  logoUrl?: string | null;
  /**
   * Whether AI replies to 4-5 star Google reviews are posted without approval.
   * Absent means ON. Replies to 1-3 star reviews always wait for an owner.
   */
  reviewAutoReply?: boolean;
};

/** GET /branches - Owner+ only. An Owner sees just their own. */
export type BranchRecord = {
  id: string;
  franchiseId: string;
  /** The invoice-number prefix, e.g. MUM01-000123. */
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  googleReviewUrl: string | null;
  googleLocationId: string | null;
  settings: BranchSettings;
  createdAt: string;
  /**
   * A branch is archived, never deleted - it holds every invoice ever raised
   * at that location. The plain GET /branches list omits archived branches
   * entirely, so this is false on every row the app operates on; it is only
   * true in the Super Owner's archive list.
   */
  isArchived: boolean;
};
