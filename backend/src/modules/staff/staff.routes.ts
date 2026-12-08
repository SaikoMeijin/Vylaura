import { Router } from 'express'
import { requireCtx } from '../../lib/context.js'
import { created, ok } from '../../lib/respond.js'
import { validate } from '../../middleware/validate.js'
import { requireOwner, requireRole } from '../../middleware/rbac.js'
import * as staff from './staff.service.js'
import { audit } from '../../lib/audit.js'
import {
  createStaffSchema, leaderboardSchema, listStaffSchema, staffServicesSchema,
  updateStaffSchema,
  type LeaderboardQuery, type ListStaffQuery, type StaffServicesQuery,
} from './staff.schema.js'

export const staffRoutes = Router()

/** Anyone billing needs the staff selector; only Owner+ manages the roster. */
const canSelect = requireRole('super_owner', 'owner', 'receptionist', 'staff')

staffRoutes.get('/', requireOwner, validate(listStaffSchema, 'query'), async (req, res) => {
  ok(res, await staff.list(requireCtx(req), req.query as unknown as ListStaffQuery))
})

/** Slim id+name list for the billing screen. */
staffRoutes.get('/active', canSelect, async (req, res) => {
  const branchId = (req.query as { branchId?: string }).branchId
  ok(res, await staff.active(requireCtx(req), branchId))
})

staffRoutes.get('/leaderboard', canSelect, validate(leaderboardSchema, 'query'), async (req, res) => {
  ok(res, await staff.leaderboard(requireCtx(req), req.query as unknown as LeaderboardQuery))
})

/**
 * Everything one person has performed - service by service, with how many
 * times and what it earned. All time unless a year and month are given.
 *
 * Owner+, like the roster it is opened from. It is a payroll and performance
 * view: it names what somebody is worth to the salon, which is not a figure
 * their colleagues get to browse.
 */
staffRoutes.get('/:id/services', requireOwner, validate(staffServicesSchema, 'query'), async (req, res) => {
  ok(res, await staff.servicesPerformed(
    requireCtx(req),
    String(req.params.id),
    req.query as unknown as StaffServicesQuery,
  ))
})

staffRoutes.post('/', requireOwner, validate(createStaffSchema), async (req, res) => {
  const row = await staff.create(requireCtx(req), req.body)
  audit(req, {
    action: 'staff.created',
    entity: 'staff',
    entityId: row.id,
    branchId: row.branchId,
    details: { commissionRate: row.commissionRate },
  })
  created(res, row)
})

staffRoutes.patch('/:id', requireOwner, validate(updateStaffSchema), async (req, res) => {
  const row = await staff.update(requireCtx(req), String(req.params.id), req.body)
  // The commission rate decides what somebody is paid, so the new value is
  // kept rather than just the fact that something changed.
  audit(req, {
    action: 'staff.updated',
    entity: 'staff',
    entityId: row.id,
    branchId: row.branchId,
    details: { fields: Object.keys(req.body as object), commissionRate: row.commissionRate },
  })
  ok(res, row)
})

staffRoutes.delete('/:id', requireOwner, async (req, res) => {
  const row = await staff.remove(requireCtx(req), String(req.params.id))
  audit(req, { action: 'staff.removed', entity: 'staff', entityId: row.id })
  ok(res, row)
})
