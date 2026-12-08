import type { Ctx, Role } from '../../lib/context.js'
import { AppError, forbidden } from '../../lib/errors.js'

/**
 * Who may create whom.
 *
 * This is the most security-sensitive code in the product. Get it wrong and a
 * receptionist promotes themselves to Owner, or an Owner of one branch creates
 * a user pointed at another branch. Everything here is enforced server-side;
 * the permission strings sent to the frontend only hide buttons.
 *
 * Note super_owner is absent from every list on purpose. A franchise's first
 * Super Owner is created during onboarding, deliberately outside the API -
 * there is no path through this codebase to mint one.
 */
const MAY_CREATE: Record<Role, Role[]> = {
  super_owner: ['owner', 'receptionist', 'staff'],
  owner: ['receptionist', 'staff'],
  receptionist: [],
  staff: [],
}

export function assertMayCreateRole(ctx: Ctx, role: Role) {
  if (role === 'super_owner') {
    throw forbidden('Super Owner accounts are created during franchise onboarding.')
  }
  if (!MAY_CREATE[ctx.role].includes(role)) {
    const label = role.replace('_', ' ')
    const article = /^[aeiou]/i.test(label) ? 'an' : 'a'
    throw forbidden(`You cannot create ${article} ${label} account.`)
  }
}

/**
 * An Owner may only ever act within their own branch. A Super Owner may target
 * any branch in their franchise, but must name one for a branch-scoped role.
 */
export function resolveTargetBranch(ctx: Ctx, role: Role, requested?: string | null): string | null {
  if (role === 'owner' || role === 'receptionist' || role === 'staff') {
    if (ctx.role === 'super_owner') {
      if (!requested) {
        throw new AppError('VALIDATION_FAILED', 'Choose a branch for this account.')
      }
      return requested
    }
    // Owner: pinned to their own branch, and a mismatch is a 403, not a
    // silent override.
    if (requested && requested !== ctx.branchId) {
      throw new AppError('WRONG_BRANCH', 'You can only add people to your own branch.')
    }
    if (!ctx.branchId) throw forbidden('Your account is not assigned to a branch.')
    return ctx.branchId
  }
  return null
}

/** Editing an existing user is bounded by the same rules as creating one. */
export function assertMayManage(ctx: Ctx, target: { role: Role; branchId: string | null; id: string }) {
  if (target.role === 'super_owner') {
    throw forbidden('Super Owner accounts cannot be managed here.')
  }
  if (ctx.role === 'super_owner') return

  if (ctx.role !== 'owner') throw forbidden()
  if (target.branchId !== ctx.branchId) {
    throw new AppError('WRONG_BRANCH', 'That person works at another branch.')
  }
  if (target.role === 'owner') {
    throw forbidden('Only a Super Owner can manage Owner accounts.')
  }
}

/**
 * Nobody edits their own account through this endpoint. Without it, an Owner
 * could quietly promote themselves to Super Owner, or lock themselves out by
 * setting isActive false and then have no way back in.
 */
export function assertNotSelf(ctx: Ctx, targetUserId: string) {
  if (ctx.userId === targetUserId) {
    throw forbidden('You cannot change your own account here.')
  }
}
