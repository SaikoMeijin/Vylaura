/** Mirrors src/lib/context.ts in the backend. */
export type Role = "super_owner" | "owner" | "receptionist" | "staff";

/**
 * Every permission string the backend can send, from its
 * modules/auth/permissions.ts.
 *
 * These exist to HIDE UI a user cannot act on. They are not security: the
 * server re-checks every action independently, so never reason "the button is
 * hidden, therefore the action is safe."
 */
export type Permission =
  | "dashboard.view_all"
  | "dashboard.view_branch"
  | "franchise.overview"
  | "branch.manage"
  | "customer.view"
  | "customer.manage"
  | "billing.create"
  | "billing.void"
  | "billing.discount"
  | "invoice.view_all"
  | "invoice.view_branch"
  | "invoice.view_own"
  | "service.view"
  | "service.manage"
  | "staff.view"
  | "staff.manage"
  | "leaderboard.view_all"
  | "leaderboard.view_branch"
  | "leaderboard.view_own"
  | "inventory.view"
  | "inventory.manage"
  | "membership.view"
  | "membership.manage"
  | "membership.apply"
  | "review.view"
  | "review.reply"
  | "whatsapp.campaign"
  | "report.view_all"
  | "report.view_branch"
  | "settings.manage"
  | "settings.branch"
  | "settings.profile";

export type Branch = {
  id: string;
  name: string;
  code: string;
  /**
   * branch.settings.logoUrl, surfaced here so EVERY role gets the salon's
   * branding. GET /branches is Owner+, so this is the only way a receptionist
   * or staff member can see it.
   */
  logoUrl: string | null;
};

/** GET /auth/me */
export type Me = {
  id: string;
  name: string;
  email: string;
  role: Role;
  franchise: { id: string; name: string };
  /** null for super_owner, who spans the whole franchise. */
  branch: Branch | null;
  /**
   * The staff row for a user who also performs services. Undocumented in
   * api-contracts.md but returned - it is how a Staff user finds their own
   * row on a leaderboard that returns only that row.
   */
  staffId: string | null;
  permissions: Permission[];
};
