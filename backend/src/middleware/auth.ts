import type { NextFunction, Request, Response } from 'express'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { env } from '../config/env.js'
import { AppError } from '../lib/errors.js'
import type { Ctx, Role } from '../lib/context.js'
import { findUserByEmail, linkSupabaseUid } from '../modules/auth/auth.repo.js'
import { findPlatformAdminByEmail } from '../modules/platform/platform.repo.js'
import { recordSignal } from './security-monitor.js'

/**
 * Supabase signs tokens with an asymmetric key (ECC). We verify against the
 * PUBLIC key published at the JWKS endpoint - there is no shared secret to
 * store or leak. jose fetches the key set once, caches it, and picks the right
 * key by the `kid` in each token header, which is why key rotation does not
 * break anything.
 */
const jwks = createRemoteJWKSet(new URL(env.SUPABASE_JWKS_URL))

/**
 * Why this salon account cannot be used, or null if it can.
 *
 * Pulled out as a pure function because it got this wrong once. The three
 * reasons are not interchangeable and the caller has to treat all three the
 * same way, which is easy to forget when they are three separate `if` blocks
 * scattered down a middleware.
 *
 * A SUSPENDED FRANCHISE LETS NOBODY IN. That is the lever for non-payment, and
 * it belongs at the single point every authenticated request passes through:
 * checked here it takes effect on the very next request and cannot be missed by
 * a handler somebody adds later. Nothing is deleted, so lifting the suspension
 * restores everyone exactly as they were.
 */
export function refusalFor(
  user: { isActive: boolean; franchiseSuspendedAt: Date | null } | null,
): string | null {
  if (!user) return 'Access denied. Contact your admin.'
  if (!user.isActive) return 'Your account has been deactivated. Contact your admin.'
  if (user.franchiseSuspendedAt) return 'This account is suspended. Please contact Vylaura support.'
  return null
}

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    throw new AppError('UNAUTHENTICATED', 'Not signed in.')
  }

  const token = header.slice('Bearer '.length)

  let payload
  try {
    const verified = await jwtVerify(token, jwks, {
      issuer: `${env.SUPABASE_URL}/auth/v1`,
      audience: 'authenticated',
    })
    payload = verified.payload
  } catch {
    // Deliberately opaque - do not tell a caller why their token failed.
    throw new AppError('UNAUTHENTICATED', 'Your session has expired. Please sign in again.')
  }

  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : null
  const supabaseUid = typeof payload.sub === 'string' ? payload.sub : null

  if (!email || !supabaseUid) {
    throw new AppError('UNAUTHENTICATED', 'Your session is missing account details.')
  }

  // THE INVITE GATE. A valid Google login is not enough.
  const user = await findUserByEmail(email)
  const refusal = refusalFor(user)

  if (refusal) {
    /*
     * ONLY ONCE THE SALON ACCOUNT HAS ALREADY BEEN REFUSED do we ask whether
     * this is one of Vylaura's own administrators. Order is the whole point: a
     * usable salon account always wins, so somebody who is both an
     * administrator and a salon owner still lands in their salon.
     *
     * The three refusals above are all reachable for an administrator, not just
     * the missing-row one. Ours had a salon account for testing and then gave it
     * up, which leaves a deactivated row behind rather than no row - and the
     * first version of this check missed that, sending them to a screen telling
     * them to ask an owner for an invite that must never be issued.
     *
     * Deliberately NOT solved by having the frontend probe /platform/me after a
     * refusal: that would add a second 403 to every denied login, and the
     * forbidden-signal threshold is 5 in five minutes, so a few refreshes by
     * somebody with a typo in their email would raise a security alert.
     *
     * One query, on a path that had already failed, and the answer only ever
     * reaches an account that has just proved it is that administrator.
     */
    const admin = await findPlatformAdminByEmail(email)
    if (admin?.isActive) {
      throw new AppError('PLATFORM_ONLY', 'This account administers Vylaura, not a salon.')
    }
    throw new AppError('NOT_INVITED', refusal)
  }

  /* Narrowing for TypeScript: `refusal` being null already proved this. */
  if (!user) throw new AppError('NOT_INVITED', 'Access denied. Contact your admin.')

  /*
   * THE IDENTITY BINDING.
   *
   * On first sign-in the row an admin created by email is linked to the Google
   * identity behind it. On every sign-in after that, the identity must still be
   * the same one.
   *
   * WITHOUT THE SECOND HALF this was trust on first use that nothing ever
   * enforced. The lookup above is by EMAIL, so any Supabase identity presenting
   * a verified token for that address was accepted, stored uid or not. A Google
   * Workspace admin can delete a user and create a new one with the same
   * address - a different person, a different `sub`, the same email - and that
   * new person would have silently inherited the departed employee's row,
   * including a Super Owner's. Nothing would have logged it.
   *
   * FAILS CLOSED. A mismatch is refused rather than re-linked, because
   * automatically re-linking is precisely the behaviour that made the check
   * pointless. Recovery is deliberately not an API: re-linking is a break-glass
   * procedure requiring direct database access, documented in
   * docs/runbooks.md, Runbook 5.
   */
  if (!user.supabaseUid) {
    await linkSupabaseUid(user.id, supabaseUid)
  } else if (user.supabaseUid !== supabaseUid) {
    recordSignal(req, 'auth_failure')
    // Opaque to the caller, exactly like a bad token. Confirming that the email
    // is known and that its binding has changed tells an attacker which
    // accounts are worth attacking at the identity provider.
    throw new AppError('UNAUTHENTICATED', 'Your session has expired. Please sign in again.')
  }

  const ctx: Ctx = {
    userId: user.id,
    franchiseId: user.franchiseId,
    branchId: user.branchId,
    role: user.role as Role,
    email: user.email,
    staffId: user.staffId,
  }

  req.ctx = ctx
  next()
}
