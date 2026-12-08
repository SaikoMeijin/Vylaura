import { Router } from 'express'
import { z } from 'zod'
import { requireCtx } from '../../lib/context.js'
import { created, ok } from '../../lib/respond.js'
import { validate } from '../../middleware/validate.js'
import { requireOwner } from '../../middleware/rbac.js'
import * as users from './user.service.js'
import { audit } from '../../lib/audit.js'

export const userRoutes = Router()
userRoutes.use(requireOwner)

const uuid = z.string().uuid()

const inviteSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(120),
  /** The Google address they will sign in with. This IS the invite. */
  email: z.string().trim().email('Enter a valid email address.').max(160),
  phone: z.string().trim().max(20).nullable().optional(),
  role: z.enum(['owner', 'receptionist', 'staff']),
  branchId: uuid.nullable().optional(),
  /** Tick for a receptionist who also cuts hair - creates their staff row too. */
  alsoPerformsServices: z.boolean().default(false),
  commissionRate: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/).optional(),
})

const updateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  /*
   * The Google address they sign in with, and with no password it is the whole
   * credential. Changing it moves access from one Google account to another,
   * which is why the audit entry below records that `email` was among the
   * fields touched.
   */
  email: z.string().trim().email('Enter a valid email address.').max(160).optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  isActive: z.boolean().optional(),
  /*
   * Changing what somebody may DO.
   *
   * super_owner is absent from this list for the same reason it is absent from
   * MAY_CREATE: a franchise's Super Owner is minted during onboarding and
   * there is no path through the API to make another. The service re-checks
   * against the caller's own role, so an Owner sending "owner" here is refused
   * rather than trusted.
   */
  role: z.enum(['owner', 'receptionist', 'staff']).optional(),
  branchId: uuid.optional(),
}).refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' })

userRoutes.get('/', async (req, res) => {
  const branchId = (req.query as { branchId?: string }).branchId
  ok(res, await users.list(requireCtx(req), branchId))
})

/**
 * Creates the app_user row that grants access. No email is sent and no
 * password exists - the person signs in with Google and the auth middleware
 * finds them here.
 */
userRoutes.post('/', validate(inviteSchema), async (req, res) => {
  const invited = await users.invite(requireCtx(req), req.body)
  // Granting access is the single most sensitive action in the product.
  audit(req, {
    action: 'user.invited',
    entity: 'app_user',
    entityId: invited.id,
    details: {
      role: invited.role,
      branchId: invited.branch?.id ?? null,
      alsoPerformsServices: Boolean(req.body.alsoPerformsServices),
    },
  })
  created(res, invited)
})

userRoutes.patch('/:id', validate(updateSchema), async (req, res) => {
  const updated = await users.update(requireCtx(req), String(req.params.id), req.body)
  audit(req, {
    action: 'user.updated',
    entity: 'app_user',
    entityId: updated.id,
    // The KEYS that changed, not the values - a name is personal data and the
    // trail only needs to answer "what was touched".
    details: { fields: Object.keys(req.body as object) },
  })
  ok(res, updated)
})

/** Revokes access. The row is kept so historical invoices still resolve. */
userRoutes.delete('/:id', async (req, res) => {
  const revoked = await users.revoke(requireCtx(req), String(req.params.id))
  audit(req, { action: 'user.revoked', entity: 'app_user', entityId: revoked.id })
  ok(res, revoked)
})
