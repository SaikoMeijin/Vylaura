import type { Role } from '../../lib/context.js'

/**
 * Sent to the frontend so it can hide what a user cannot do. This is a UX
 * convenience ONLY - the server re-checks every action. Never treat the
 * absence of a permission string as security.
 *
 * Mirrors the access matrix in the implementation plan.
 */
const PERMISSIONS: Record<Role, string[]> = {
  super_owner: [
    'dashboard.view_all', 'franchise.overview', 'branch.manage',
    'customer.view', 'customer.manage',
    'billing.create', 'billing.void', 'billing.discount',
    'invoice.view_all',
    'service.view', 'service.manage',
    'staff.view', 'staff.manage', 'leaderboard.view_all',
    'inventory.view', 'inventory.manage',
    'membership.view', 'membership.manage',
    'review.view', 'review.reply',
    'whatsapp.campaign',
    'report.view_all',
    'settings.manage',
  ],
  owner: [
    'dashboard.view_branch',
    'customer.view', 'customer.manage',
    'billing.create', 'billing.void', 'billing.discount',
    'invoice.view_branch',
    'service.view', 'service.manage',
    'staff.view', 'staff.manage', 'leaderboard.view_branch',
    'inventory.view', 'inventory.manage',
    'membership.view', 'membership.manage',
    'review.view', 'review.reply',
    'whatsapp.campaign',
    'report.view_branch',
    'settings.branch',
  ],
  receptionist: [
    'customer.view', 'customer.manage',
    'billing.create', 'billing.discount',
    'invoice.view_branch',
    'service.view',
    'membership.view', 'membership.apply',
    'settings.profile',
  ],
  staff: [
    'billing.create',
    // No invoice.view_own: the client's decision is that staff do not see the
    // invoice register at all - not their own bills, not bills they worked on.
    // GET /billing/invoices returns 403 for them; the frontend hiding the nav
    // item is a courtesy, this is the gate.
    'service.view',
    'leaderboard.view_own',
    'settings.profile',
  ],
}

export function permissionsFor(role: Role): string[] {
  return PERMISSIONS[role]
}
