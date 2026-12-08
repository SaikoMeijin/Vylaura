import type { NextFunction, Request, Response } from 'express'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { env } from '../config/env.js'
import { AppError } from '../lib/errors.js'
import { recordSignal } from './security-monitor.js'
import { findPlatformAdminByEmail, linkPlatformAdminUid, touchPlatformAdmin } from '../modules/platform/platform.repo.js'

/**
 * Authentication for VYLAURA'S OWN staff, not a salon's.
 *
 * A SEPARATE MIDDLEWARE AND A SEPARATE TABLE, DELIBERATELY.
 *
 * `authenticate` builds a tenant context: a franchise id that every query in the
 * product filters on. A platform administrator has no franchise, so folding
 * them into that middleware would mean a context with a null or wildcard
 * franchise flowing into repository functions built on the assumption that it is
 * always present. One missed check there is a cross-tenant leak, and the
 * isolation suite - which CLAUDE.md calls the security guarantee - would need an
 * exception carved into it.
 *
 * So the two never meet. This middleware guards `/api/v1/platform/*` only, and
 * it never produces a `req.ctx`, so a platform token reaching a tenant route
 * would be rejected there for having no context at all.
 *
 * Holding both kinds of access is possible and is an explicit grant in both
 * places: a row in `platform_admin` and a row in `app_user`. Neither implies the
 * other, and there is no route that turns one into the other.
 */

/** Same JWKS as the tenant path: one identity provider, two authorisation lists. */
const jwks = createRemoteJWKSet(new URL(env.SUPABASE_JWKS_URL))

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Set only on `/api/v1/platform/*`. Never carries a franchise. */
      platform?: { id: string; email: string; name: string }
    }
  }
}

export async function authenticatePlatform(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    throw new AppError('UNAUTHENTICATED', 'Not signed in.')
  }

  let payload
  try {
    const verified = await jwtVerify(header.slice('Bearer '.length), jwks, {
      issuer: `${env.SUPABASE_URL}/auth/v1`,
      audience: 'authenticated',
    })
    payload = verified.payload
  } catch {
    throw new AppError('UNAUTHENTICATED', 'Your session has expired. Please sign in again.')
  }

  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : null
  const supabaseUid = typeof payload.sub === 'string' ? payload.sub : null
  if (!email || !supabaseUid) {
    throw new AppError('UNAUTHENTICATED', 'Your session is missing account details.')
  }

  const admin = await findPlatformAdminByEmail(email)

  /*
   * DELIBERATELY THE SAME REFUSAL AS AN UNKNOWN TOKEN.
   *
   * A salon owner poking at /api/v1/platform learns nothing about whether these
   * routes exist or who may use them. Telling them "you are not a platform
   * admin" confirms both. It is also counted, because a signed-in user probing
   * this surface is worth knowing about.
   */
  if (!admin || !admin.isActive) {
    recordSignal(req, 'forbidden')
    throw new AppError('FORBIDDEN', 'Not available.')
  }

  /*
   * The same identity binding the tenant path uses. Bound on first sign-in,
   * verified afterwards, so an address re-issued at the identity provider
   * cannot inherit provisioning access for the whole platform.
   */
  if (!admin.supabaseUid) {
    await linkPlatformAdminUid(admin.id, supabaseUid)
  } else if (admin.supabaseUid !== supabaseUid) {
    recordSignal(req, 'auth_failure')
    throw new AppError('UNAUTHENTICATED', 'Your session has expired. Please sign in again.')
  }

  req.platform = { id: admin.id, email: admin.email, name: admin.name }

  // Fire and forget: a "last seen" write must never fail a request.
  void touchPlatformAdmin(admin.id)

  next()
}

/** Reads the platform identity, or refuses. For use inside platform handlers. */
export function requirePlatform(req: Request) {
  if (!req.platform) throw new AppError('FORBIDDEN', 'Not available.')
  return req.platform
}
