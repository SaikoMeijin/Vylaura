import { Router } from 'express'
import { requireCtx } from '../../lib/context.js'
import { AppError } from '../../lib/errors.js'
import { ok, created } from '../../lib/respond.js'
import { requireSuperOwner } from '../../middleware/rbac.js'
import { audit } from '../../lib/audit.js'
import * as repo from './legal.repo.js'

/**
 * ACCEPTANCE OF THE TERMS, RECORDED RATHER THAN ASSERTED.
 *
 * The "by continuing you agree" line on the login page is a statement. These
 * two routes are the evidence behind it.
 */
export const legalRoutes = Router()

/**
 * Status, readable by ANYONE signed in.
 *
 * Deliberately not restricted to a Super Owner. The frontend has to know
 * whether to show the acceptance step before it renders anything, and a 403
 * here for a receptionist would either flash a screen at them or force the
 * client to special-case the error. They simply get `mustAccept: false`.
 */
legalRoutes.get('/acceptance', async (req, res) => {
  const ctx = requireCtx(req)
  const status = await repo.acceptanceStatus(ctx)

  ok(res, {
    ...status,
    /*
     * WHO IS ACTUALLY ASKED. Only a Super Owner, because the Terms bind the
     * BUSINESS and they are the only role that can bind it.
     *
     * NOBODY ELSE IS EVER BLOCKED. A receptionist with a customer at the
     * counter must not meet a legal screen: blocking them buys no evidence -
     * their acceptance would not bind the salon - and costs a real queue in a
     * real salon. The evidence comes from the one person whose acceptance
     * counts.
     */
    mustAccept: !status.accepted && ctx.role === 'super_owner',
  })
})

/**
 * Records acceptance for the whole franchise.
 *
 * THE BODY CARRIES NO VERSION. The server decides what is being accepted from
 * LEGAL_VERSIONS; a request that could name its own version could claim to
 * have accepted something nobody was ever shown, which is the exact claim this
 * record exists to answer.
 *
 * Super Owner only, and that is the whole point rather than an access-control
 * detail: acceptance is per business, not per person, so one acceptance covers
 * the franchise and a Super Owner appointed later inherits it rather than
 * being asked again.
 */
legalRoutes.post('/acceptance', requireSuperOwner, async (req, res) => {
  const ctx = requireCtx(req)

  const status = await repo.acceptanceStatus(ctx)
  if (status.accepted) {
    /*
     * Already current. Refused rather than written, so a double-submit or a
     * refreshed tab does not add a second identical row - the trail should
     * record decisions, not clicks.
     */
    throw new AppError('CONFLICT', 'These versions have already been accepted.')
  }

  const row = await repo.recordAcceptance(ctx, {
    ipAddress: req.ip ?? null,
    userAgent: req.get('user-agent') ?? null,
  })

  audit(req, {
    action: 'terms.accepted',
    entity: 'terms_acceptance',
    entityId: row.id,
    details: {
      termsVersion: row.termsVersion,
      privacyVersion: row.privacyVersion,
      acceptedByEmail: row.acceptedByEmail,
    },
  })

  created(res, {
    acceptedAt: row.acceptedAt,
    termsVersion: row.termsVersion,
    privacyVersion: row.privacyVersion,
  })
})
