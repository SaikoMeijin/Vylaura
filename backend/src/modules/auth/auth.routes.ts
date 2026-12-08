import { Router } from 'express'
import { requireCtx } from '../../lib/context.js'
import { ok } from '../../lib/respond.js'
import { AppError } from '../../lib/errors.js'
import { findUserByEmail } from './auth.repo.js'
import { permissionsFor } from './permissions.js'

export const authRoutes = Router()

/**
 * GET /auth/me
 *
 * Called immediately after Supabase sign-in. Reaching this handler at all
 * means the invite gate in the auth middleware already passed - anyone without
 * an app_user row was rejected with 403 NOT_INVITED before getting here.
 */
authRoutes.get('/me', async (req, res) => {
  const ctx = requireCtx(req)
  const user = await findUserByEmail(ctx.email)

  if (!user) {
    // Only reachable if the row was deleted between middleware and handler.
    throw new AppError('NOT_INVITED', 'Access denied. Contact your admin.')
  }

  ok(res, {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    franchise: { id: user.franchiseId, name: user.franchiseName },
    branch: user.branchId
      ? {
          id: user.branchId,
          name: user.branchName,
          code: user.branchCode,
          // So a receptionist or staff member sees the salon's branding
          // rather than an initials badge. Null until the client supplies
          // artwork; the frontend falls back on its own.
          logoUrl: (user.branchSettings as { logoUrl?: string } | null)?.logoUrl ?? null,
        }
      : null,
    staffId: user.staffId,
    permissions: permissionsFor(ctx.role),
  })
})
