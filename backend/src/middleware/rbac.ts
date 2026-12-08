import type { NextFunction, Request, Response } from 'express'
import { forbidden } from '../lib/errors.js'
import { requireCtx, type Role } from '../lib/context.js'

/**
 * Coarse role gate. Fine-grained rules (a Staff member seeing only their own
 * leaderboard row) belong in the service layer, where the data is in hand.
 *
 * Layer 2 of 4: auth -> RBAC -> repo tenant scoping -> RLS deny-all.
 */
export function requireRole(...allowed: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const ctx = requireCtx(req)
    if (!allowed.includes(ctx.role)) {
      throw forbidden()
    }
    next()
  }
}

/** Anyone who manages a branch or the franchise. */
export const requireOwner = requireRole('super_owner', 'owner')

/** Super Owner only - franchise overview, branch management. */
export const requireSuperOwner = requireRole('super_owner')

/** Anyone who can ring up a bill. */
export const requireBilling = requireRole('super_owner', 'owner', 'receptionist', 'staff')
