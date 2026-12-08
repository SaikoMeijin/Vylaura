import { Router } from 'express'
import { z } from 'zod'
import { requireCtx } from '../../lib/context.js'
import { ok } from '../../lib/respond.js'
import { validate } from '../../middleware/validate.js'
import { requireOwner, requireRole, requireSuperOwner } from '../../middleware/rbac.js'
import * as dashboard from './dashboard.service.js'

export const dashboardRoutes = Router()

const branchQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
})

const footfallSchema = z.object({
  /** A trailing window, not a calendar one. See dashboard.service.footfall. */
  period: z.enum(['week', 'month']).default('week'),
  branchId: z.string().uuid().optional(),
})

const comparisonSchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
})

/** Single branch, with the monthly revenue goal tracker. */
dashboardRoutes.get('/owner', requireOwner, validate(branchQuerySchema, 'query'), async (req, res) => {
  const branchId = (req.query as { branchId?: string }).branchId
  ok(res, await dashboard.owner(requireCtx(req), branchId))
})

/** Every branch's goal bar, sorted so the one needing attention is first. */
dashboardRoutes.get('/super-owner', requireSuperOwner, async (req, res) => {
  ok(res, await dashboard.superOwner(requireCtx(req)))
})

/** Side-by-side branch comparison for any month. */
dashboardRoutes.get('/branch-comparison', requireSuperOwner, validate(comparisonSchema, 'query'), async (req, res) => {
  const q = req.query as { year?: number; month?: number }
  ok(res, await dashboard.branchComparison(requireCtx(req), q))
})

/**
 * Footfall: how many people came in today, and the trend behind it.
 *
 * Open to the receptionist as well as the owner. It is the counter's own
 * number - they are the person who watched those people walk in - and it
 * carries no money, so it discloses nothing the desk cannot already see.
 */
dashboardRoutes.get(
  '/footfall',
  requireRole('super_owner', 'owner', 'receptionist'),
  validate(footfallSchema, 'query'),
  async (req, res) => {
    const q = req.query as unknown as { period: 'week' | 'month'; branchId?: string }
    ok(res, await dashboard.footfall(requireCtx(req), q))
  },
)

/** Today's counter only - no goal, no analytics. */
dashboardRoutes.get(
  '/receptionist',
  requireRole('super_owner', 'owner', 'receptionist', 'staff'),
  validate(branchQuerySchema, 'query'),
  async (req, res) => {
    const branchId = (req.query as { branchId?: string }).branchId
    ok(res, await dashboard.receptionist(requireCtx(req), branchId))
  },
)
