import type { Request } from 'express'
import { AppError, forbidden } from './errors.js'

export type Role = 'super_owner' | 'owner' | 'receptionist' | 'staff'

/**
 * The tenant scope for one request, built from the verified JWT.
 *
 * THIS IS THE SECURITY BOUNDARY. Every repository function takes it as its
 * first argument and filters on it. RLS will not save you - the backend
 * connects with a role that bypasses it.
 */
export type Ctx = {
  userId: string
  franchiseId: string
  /** null only for super_owner, who is scoped to the whole franchise. */
  branchId: string | null
  role: Role
  email: string
  /** The staff row for this user, if they also perform services. */
  staffId: string | null
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      ctx?: Ctx
    }
  }
}

/** Throws rather than returning undefined - a route without ctx is a bug. */
export function requireCtx(req: Request): Ctx {
  if (!req.ctx) {
    throw new AppError('UNAUTHENTICATED', 'Not signed in.')
  }
  return req.ctx
}

/**
 * For a resource that may be branch-exclusive OR shared across the franchise.
 *
 * A service, combo or discount rule with a null branchId belongs to the whole
 * franchise and any Owner may manage it. One pinned to a branch belongs to
 * that branch, and an Owner elsewhere has no business editing it - they cannot
 * see it on their own menu, and changing it changes another branch's prices.
 *
 * A Super Owner spans the franchise, so anything inside it is theirs. The
 * branch id itself is verified as one of their own by verifyBranchScope
 * before it ever reaches here.
 */
export function assertOwnBranchOrShared(ctx: Ctx, branchId: string | null | undefined) {
  if (ctx.role === 'super_owner') return
  if (branchId == null) return
  if (branchId !== ctx.branchId) {
    throw new AppError('WRONG_BRANCH', 'That branch is not yours.')
  }
}

/**
 * Resolves which branch a request is asking about.
 *
 * A Super Owner may pass ?branchId=... to narrow to one branch, or omit it to
 * span the whole franchise (returns null). Everyone else is pinned to their own
 * branch, and passing someone else's is a 403 rather than a silent override.
 */
export function resolveBranchScope(ctx: Ctx, requested?: string): string | null {
  if (ctx.role === 'super_owner') {
    /*
     * A Super Owner has no branch on their token, so whatever they name is
     * used. That it is one of THEIR branches is established earlier, by
     * verifyBranchScope in the middleware chain - without that check this
     * return accepted another franchise's branch id, and several write paths
     * used it. See middleware/branch-scope.ts.
     */
    return requested ?? null
  }
  if (requested && requested !== ctx.branchId) {
    throw new AppError('WRONG_BRANCH', 'That branch is not yours.')
  }
  if (!ctx.branchId) {
    throw forbidden('Your account is not assigned to a branch.')
  }
  return ctx.branchId
}
