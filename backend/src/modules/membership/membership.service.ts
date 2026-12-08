import type { Ctx } from '../../lib/context.js'
import { resolveBranchScope } from '../../lib/context.js'
import { AppError, businessRule, notFound } from '../../lib/errors.js'
import { addDaysLocal, todayLocal } from '../../lib/period.js'
import * as repo from './membership.repo.js'

/**
 * MEMBERSHIP, v2 - benefit-based.
 *
 * Three tiers, seeded per franchise by migration. Everything about them is
 * editable by an Owner or Super Owner - price, duration, benefit counts and
 * allowances - because those are the salon's decisions to make and they should
 * not have to ask a developer to reprice an offer.
 *
 * Two things stay put. The TIER itself is the row's identity, so it cannot be
 * repointed. And existing memberships are unaffected by any edit: benefit
 * counts are copied onto the membership at purchase, so changing Gold tomorrow
 * never alters what somebody bought today.
 *
 * A plan CAN now be created, but only for a tier that has no live plan.
 *
 * The three tiers are the product's shape: they carry the badge, the copy and
 * the customer's mental model of what they bought. Two live Golds at different
 * prices would be unreadable on the membership screen and ambiguous at the
 * counter, so the constraint is one active plan per tier.
 *
 * What this is genuinely for: a salon that withdrew a tier and wants it back,
 * and a newly provisioned franchise setting itself up. A genuine FOURTH tier
 * needs a new value on the `membership_tier` enum and a badge colour to go with
 * it, which is a naming decision for the business rather than a form field.
 */

export const listPlans = (ctx: Ctx, includeInactive = false) =>
  repo.listPlans(ctx, includeInactive)

export async function createPlan(ctx: Ctx, input: {
  tier: 'silver' | 'gold' | 'royal'
  name: string
  price: string
  durationDays?: number
  freeHaircuts?: number
  standardPicks?: number
  premiumPicks?: number
  haircutAllowance?: string
  standardAllowance?: string
  premiumAllowance?: string
  billDiscountAmount?: string
  billDiscountMinTotal?: string
  discountPercent?: string
  isMostPopular?: boolean
}) {
  const taken = await repo.activePlanForTier(ctx, input.tier)
  if (taken) {
    throw businessRule(
      `"${taken.name}" is already the live ${input.tier} plan. Edit it, or withdraw it first.`,
    )
  }

  return repo.createPlan(ctx, {
    tier: input.tier,
    name: input.name,
    price: input.price,
    /* Sixty days is the shape of every tier the product ships with, and the
       window the benefit model was designed around. */
    durationDays: input.durationDays ?? 60,
    freeHaircuts: input.freeHaircuts ?? 0,
    standardPicks: input.standardPicks ?? 0,
    premiumPicks: input.premiumPicks ?? 0,
    haircutAllowance: input.haircutAllowance ?? '0',
    standardAllowance: input.standardAllowance ?? '0',
    premiumAllowance: input.premiumAllowance ?? '0',
    /* Zero on both means the tier carries no one-time bill benefit, which is
       true of everything except Royal. */
    billDiscountAmount: input.billDiscountAmount ?? '0',
    billDiscountMinTotal: input.billDiscountMinTotal ?? '0',
    /* Zero is the allowance model, which is what the product ships with. */
    discountPercent: input.discountPercent ?? '0',
    isMostPopular: input.isMostPopular ?? false,
  })
}

export async function updatePlan(ctx: Ctx, id: string, patch: {
  name?: string
  price?: string
  durationDays?: number
  freeHaircuts?: number
  standardPicks?: number
  premiumPicks?: number
  haircutAllowance?: string
  standardAllowance?: string
  premiumAllowance?: string
  billDiscountAmount?: string
  billDiscountMinTotal?: string
  discountPercent?: string
  isMostPopular?: boolean
  isActive?: boolean
}) {
  const row = await repo.updatePlan(ctx, id, patch)
  if (!row) throw notFound('Membership plan')
  return row
}

export async function deletePlan(ctx: Ctx, id: string) {
  const row = await repo.softDeletePlan(ctx, id)
  if (!row) throw notFound('Membership plan')
  return { id: row.id }
}

// ------------------------------------------------------------ memberships

export async function listMemberships(ctx: Ctx, query: {
  branchId?: string
  status?: 'active' | 'expired' | 'cancelled'
}) {
  const branchId = resolveBranchScope(ctx, query.branchId)
  return repo.listMemberships(ctx, branchId, query.status)
}

/**
 * Sells a membership OUTSIDE the billing screen.
 *
 * The normal route is a line on a bill, which is how the fee reaches revenue -
 * see the billing module. This stays for a correction or a backfill, and takes
 * the same counter snapshot from the plan so the two cannot diverge.
 *
 * The benefit counts are copied at purchase, so editing a plan afterwards
 * never changes what an existing member holds.
 */
export async function sell(ctx: Ctx, input: {
  customerId: string
  planId: string
  branchId?: string
  startDate?: string
}, now = new Date()) {
  const branchId = resolveBranchScope(ctx, input.branchId)
  if (!branchId) throw businessRule('Choose a branch.')

  const plan = await repo.findPlan(ctx, input.planId)
  if (!plan) throw notFound('Membership plan')
  if (!plan.isActive) {
    throw businessRule(`"${plan.name}" is no longer on sale.`)
  }

  const existing = await repo.activeForCustomer(ctx, input.customerId)
  if (existing) {
    throw new AppError(
      'CONFLICT',
      `This customer already has an active ${existing.planName} until ${existing.endDate}.`,
      { membership: existing },
    )
  }

  const start = input.startDate ?? todayLocal(now)

  const created = await repo.sell(ctx, {
    customerId: input.customerId,
    planId: plan.id,
    branchId,
    startDate: start,
    // Days, not months - every tier runs 60 days and there is no month to clamp.
    endDate: addDaysLocal(start, plan.durationDays),
    freeHaircuts: plan.freeHaircuts,
    standardPicks: plan.standardPicks,
    premiumPicks: plan.premiumPicks,
  })

  return {
    id: created.id,
    tier: plan.tier,
    planName: plan.name,
    price: plan.price,
    startDate: created.startDate,
    endDate: created.endDate,
    status: created.status,
    haircutsRemaining: created.haircutsRemaining,
    standardPicksRemaining: created.standardPicksRemaining,
    premiumPicksRemaining: created.premiumPicksRemaining,
  }
}

export async function cancel(ctx: Ctx, id: string) {
  const row = await repo.cancel(ctx, id)
  if (!row) throw notFound('Membership')
  return { id: row.id, status: row.status }
}

export const activeForCustomer = (ctx: Ctx, customerId: string) =>
  repo.activeForCustomer(ctx, customerId)

export const historyForCustomer = (ctx: Ctx, customerId: string) =>
  repo.historyForCustomer(ctx, customerId)

export const redemptionsFor = (ctx: Ctx, membershipId: string) =>
  repo.redemptionsForMembership(ctx, membershipId)

/**
 * Nightly job entry point. Unused benefits expire with the membership - there
 * is no rollover, deliberately. Returns customer ids that need re-segmenting.
 */
export async function expireOverdue(now = new Date()) {
  return repo.expireOverdue(now)
}
