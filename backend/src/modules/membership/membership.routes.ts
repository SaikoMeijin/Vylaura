import { Router } from 'express'
import { z } from 'zod'
import { requireCtx } from '../../lib/context.js'
import { created, ok } from '../../lib/respond.js'
import { validate } from '../../middleware/validate.js'
import { requireOwner, requireRole } from '../../middleware/rbac.js'
import * as memberships from './membership.service.js'
import { audit } from '../../lib/audit.js'

export const membershipRoutes = Router()

const uuid = z.string().uuid()
const money = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Enter an amount like 499 or 499.00')
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')

/**
 * An owner may change anything about a tier except which tier it is.
 *
 * `tier` is absent on purpose: it is the row's identity, unique per franchise,
 * and it drives the badge on every screen. Re-pointing Gold at Silver would
 * relabel every membership already sold under it.
 *
 * Editing a tier never affects existing members - their benefit counts were
 * copied onto the membership when they bought it.
 */
const createPlanSchema = z.object({
  tier: z.enum(['silver', 'gold', 'royal']),
  name: z.string().trim().min(1, 'Enter a name.').max(80),
  price: money,
  durationDays: z.number().int().min(1).max(730).optional(),
  freeHaircuts: z.number().int().min(0).max(20).optional(),
  standardPicks: z.number().int().min(0).max(20).optional(),
  premiumPicks: z.number().int().min(0).max(20).optional(),
  haircutAllowance: money.optional(),
  standardAllowance: money.optional(),
  premiumAllowance: money.optional(),
  billDiscountAmount: money.optional(),
  billDiscountMinTotal: money.optional(),
  /**
   * A flat percentage off, INSTEAD of the allowance model.
   *
   * Leave at 0 for the allowance behaviour the product ships with. Above
   * zero it takes precedence: the one-time bill discount is ignored and
   * rule discounts do not stack on top.
   */
  discountPercent: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/).optional(),
  isMostPopular: z.boolean().optional(),
})

const updatePlanSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(80).optional(),
  price: money.optional(),
  durationDays: z.number().int().min(1).max(730).optional(),
  freeHaircuts: z.number().int().min(0).max(20).optional(),
  standardPicks: z.number().int().min(0).max(20).optional(),
  premiumPicks: z.number().int().min(0).max(20).optional(),
  haircutAllowance: money.optional(),
  standardAllowance: money.optional(),
  premiumAllowance: money.optional(),
  /** Set both to zero to remove the one-time bill benefit from a tier. */
  billDiscountAmount: money.optional(),
  billDiscountMinTotal: money.optional(),
  /**
   * A flat percentage off, INSTEAD of the allowance model.
   *
   * Leave at 0 for the allowance behaviour the product ships with. Above
   * zero it takes precedence: the one-time bill discount is ignored and
   * rule discounts do not stack on top.
   */
  discountPercent: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/).optional(),
  isMostPopular: z.boolean().optional(),
  isActive: z.boolean().optional(),
}).refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' })

const sellSchema = z.object({
  customerId: uuid,
  planId: uuid,
  branchId: uuid.optional(),
  /** Defaults to today in salon-local time. */
  startDate: isoDate.optional(),
})

const listSchema = z.object({
  branchId: uuid.optional(),
  status: z.enum(['active', 'expired', 'cancelled']).optional(),
})

/** Receptionists sell memberships at the counter; only Owner+ define plans. */
const canSell = requireRole('super_owner', 'owner', 'receptionist')

// ----------------------------------------------------------------- plans

membershipRoutes.get('/plans', canSell, async (req, res) => {
  const includeInactive = (req.query as { includeInactive?: string }).includeInactive === 'true'
  ok(res, await memberships.listPlans(requireCtx(req), includeInactive))
})

/**
 * A new plan, for a tier with no live plan.
 *
 * One active plan per tier: two live Golds at different prices would be
 * ambiguous at the counter and unreadable on the membership screen.
 */
membershipRoutes.post('/plans', requireOwner, validate(createPlanSchema), async (req, res) => {
  const row = await memberships.createPlan(requireCtx(req), req.body)

  audit(req, {
    action: 'membership_plan.updated',
    entity: 'membership_plan',
    entityId: row.id,
    details: { created: true, tier: row.tier, price: row.price },
  })

  created(res, row)
})

membershipRoutes.patch('/plans/:id', requireOwner, validate(updatePlanSchema), async (req, res) => {
  const row = await memberships.updatePlan(requireCtx(req), String(req.params.id), req.body)
  // Repricing a tier changes what every future member pays.
  audit(req, {
    action: 'membership_plan.updated',
    entity: 'membership_plan',
    entityId: row.id,
    details: { tier: row.tier, price: row.price, fields: Object.keys(req.body as object) },
  })
  ok(res, row)
})

/** Withdraws a tier from sale. Existing members keep what they paid for. */
membershipRoutes.delete('/plans/:id', requireOwner, async (req, res) => {
  const row = await memberships.deletePlan(requireCtx(req), String(req.params.id))
  audit(req, {
    action: 'membership_plan.withdrawn',
    entity: 'membership_plan',
    entityId: row.id,
  })
  ok(res, row)
})

// ------------------------------------------------------------ memberships

membershipRoutes.get('/', canSell, validate(listSchema, 'query'), async (req, res) => {
  const q = req.query as unknown as z.infer<typeof listSchema>
  ok(res, await memberships.listMemberships(requireCtx(req), q))
})

membershipRoutes.post('/', canSell, validate(sellSchema), async (req, res) => {
  created(res, await memberships.sell(requireCtx(req), req.body))
})

membershipRoutes.get('/customer/:customerId', canSell, async (req, res) => {
  const ctx = requireCtx(req)
  const customerId = String(req.params.customerId)
  const [active, history] = await Promise.all([
    memberships.activeForCustomer(ctx, customerId),
    memberships.historyForCustomer(ctx, customerId),
  ])
  ok(res, { active, history })
})

/** What this member has actually spent, and on what. */
membershipRoutes.get('/:id/redemptions', canSell, async (req, res) => {
  ok(res, await memberships.redemptionsFor(requireCtx(req), String(req.params.id)))
})

membershipRoutes.post('/:id/cancel', requireOwner, async (req, res) => {
  const row = await memberships.cancel(requireCtx(req), String(req.params.id))
  // Cancelling takes away benefits a customer paid for. It needs a name on it.
  audit(req, { action: 'membership.cancelled', entity: 'membership', entityId: row.id })
  ok(res, row)
})
