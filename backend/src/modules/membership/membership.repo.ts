import { and, asc, desc, eq, gte, isNull, lt, sql } from 'drizzle-orm'
import { db } from '../../db/client.js'
import {
  customer, membership, membershipPlan, membershipRedemption, service,
} from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'

const planScope = (ctx: Ctx) =>
  and(eq(membershipPlan.franchiseId, ctx.franchiseId), isNull(membershipPlan.deletedAt))

// ----------------------------------------------------------------- plans

/**
 * The tier cards, cheapest first - which is also Silver, Gold, Royal.
 *
 * Ordering by price rather than by the enum keeps the display order correct if
 * a franchise ever reprices a tier.
 */
export async function listPlans(ctx: Ctx, includeInactive = false) {
  return db
    .select({
      id: membershipPlan.id,
      tier: membershipPlan.tier,
      name: membershipPlan.name,
      price: membershipPlan.price,
      durationDays: membershipPlan.durationDays,
      freeHaircuts: membershipPlan.freeHaircuts,
      standardPicks: membershipPlan.standardPicks,
      premiumPicks: membershipPlan.premiumPicks,
      haircutAllowance: membershipPlan.haircutAllowance,
      standardAllowance: membershipPlan.standardAllowance,
      premiumAllowance: membershipPlan.premiumAllowance,
      billDiscountAmount: membershipPlan.billDiscountAmount,
      billDiscountMinTotal: membershipPlan.billDiscountMinTotal,
      discountPercent: membershipPlan.discountPercent,
      isMostPopular: membershipPlan.isMostPopular,
      isActive: membershipPlan.isActive,
      activeMembers: sql<number>`(
        select count(*)::int from ${membership}
         where ${membership.planId} = ${membershipPlan.id}
           and ${membership.status} = 'active'
           and ${membership.endDate} >= current_date
      )`,
    })
    .from(membershipPlan)
    .where(and(
      planScope(ctx),
      includeInactive ? undefined : eq(membershipPlan.isActive, true),
    ))
    .orderBy(asc(membershipPlan.price))
}

export async function findPlan(ctx: Ctx, id: string) {
  const rows = await db.select().from(membershipPlan)
    .where(and(planScope(ctx), eq(membershipPlan.id, id))).limit(1)
  return rows[0] ?? null
}

/**
 * The whole tier is editable by an owner, except its TIER.
 *
 * Price, duration, benefit counts and allowances are all business decisions
 * the salon should be able to make without asking a developer - the client was
 * explicit about not wanting to come back for a code change every time they
 * rethink an offer.
 *
 * `tier` stays fixed because it is the row's identity: it is unique per
 * franchise, it drives the badge shown on every screen, and re-pointing Gold
 * at Silver would silently relabel every membership already sold.
 */
/** Is this tier already taken by a live plan in this franchise? */
export async function activePlanForTier(ctx: Ctx, tier: 'silver' | 'gold' | 'royal') {
  const rows = await db
    .select({ id: membershipPlan.id, name: membershipPlan.name })
    .from(membershipPlan)
    .where(and(
      eq(membershipPlan.franchiseId, ctx.franchiseId),
      eq(membershipPlan.tier, tier),
      eq(membershipPlan.isActive, true),
      isNull(membershipPlan.deletedAt),
    ))
    .limit(1)
  return rows[0] ?? null
}

export async function createPlan(ctx: Ctx, input: {
  tier: 'silver' | 'gold' | 'royal'
  name: string
  price: string
  durationDays: number
  freeHaircuts: number
  standardPicks: number
  premiumPicks: number
  haircutAllowance: string
  standardAllowance: string
  premiumAllowance: string
  billDiscountAmount: string
  billDiscountMinTotal: string
  discountPercent: string
  isMostPopular: boolean
}) {
  /*
   * RE-OFFERING A WITHDRAWN TIER, NOT JUST INSERTING.
   *
   * `membership_plan_tier_uq` spans (franchise_id, tier) and does NOT consider
   * deleted_at, while withdrawing a tier is a SOFT delete - the row stays. So a
   * plain insert works exactly once per tier, forever: withdraw Silver and the
   * salon can never sell Silver again, because recreating it collides with the
   * row that is still sitting there.
   *
   * That is the state the first real salon was in. The three tiers are seeded at
   * provisioning, one of them was withdrawn, and there was no way back.
   *
   * A withdrawn tier is therefore RESURRECTED with the new figures rather than
   * inserted alongside. That is also the honest semantic: this is the same tier
   * being offered again, existing members of it are still members, and their
   * benefits still resolve through this row.
   *
   * `returning()` on a no-match update yields nothing, so the insert below stays
   * the path for a tier that has genuinely never existed.
   */
  const [existing] = await db
    .select({ id: membershipPlan.id, deletedAt: membershipPlan.deletedAt })
    .from(membershipPlan)
    .where(and(
      eq(membershipPlan.franchiseId, ctx.franchiseId),
      eq(membershipPlan.tier, input.tier),
    ))
    .limit(1)

  if (existing) {
    /*
     * An ACTIVE plan of this tier already exists. The service refuses this
     * first, with a message naming the live plan, so reaching here is a
     * programming error rather than something a user did - but resurrecting
     * would silently reprice a tier that is on sale, so it must not fall
     * through.
     */
    if (existing.deletedAt === null) {
      throw new Error(
        `createPlan reached an active ${input.tier} plan; the caller must refuse this first`,
      )
    }

    const [restored] = await db
      .update(membershipPlan)
      /*
       * BOTH flags, because softDeletePlan sets both. `deleted_at` is the row's
       * tombstone and `is_active` is what listPlans filters on for the counter,
       * so clearing only the first brings the tier back as a row nobody can
       * sell - which is indistinguishable, on screen, from it not coming back
       * at all. Caught by the test that asks whether the counter can see it.
       */
      .set({ ...input, deletedAt: null, isActive: true, updatedAt: new Date() })
      .where(and(
        eq(membershipPlan.id, existing.id),
        eq(membershipPlan.franchiseId, ctx.franchiseId),
      ))
      .returning()
    return restored!
  }

  const [row] = await db
    .insert(membershipPlan)
    .values({ ...input, franchiseId: ctx.franchiseId })
    .returning()
  return row!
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
  const [row] = await db.update(membershipPlan)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(planScope(ctx), eq(membershipPlan.id, id)))
    .returning()
  return row ?? null
}

/**
 * Withdraws a tier from sale. Existing members keep their membership - taking
 * a plan off the menu must never cancel what people have already paid for.
 */
export async function softDeletePlan(ctx: Ctx, id: string) {
  const [row] = await db.update(membershipPlan)
    .set({ deletedAt: new Date(), isActive: false })
    .where(and(planScope(ctx), eq(membershipPlan.id, id)))
    .returning()
  return row ?? null
}

// ------------------------------------------------------------ memberships

/** The live membership, with what is left of it. Used at billing and on the customer page. */
export async function activeForCustomer(ctx: Ctx, customerId: string) {
  const rows = await db
    .select({
      id: membership.id,
      planId: membership.planId,
      planName: membershipPlan.name,
      tier: membershipPlan.tier,
      status: membership.status,
      startDate: membership.startDate,
      endDate: membership.endDate,
      haircutsRemaining: membership.haircutsRemaining,
      standardPicksRemaining: membership.standardPicksRemaining,
      premiumPicksRemaining: membership.premiumPicksRemaining,
      billDiscountUsed: membership.billDiscountUsed,
      billDiscountAmount: membershipPlan.billDiscountAmount,
      billDiscountMinTotal: membershipPlan.billDiscountMinTotal,
    })
    .from(membership)
    .innerJoin(membershipPlan, eq(membershipPlan.id, membership.planId))
    .innerJoin(customer, eq(customer.id, membership.customerId))
    .where(and(
      eq(membership.customerId, customerId),
      eq(customer.franchiseId, ctx.franchiseId),
      eq(membership.status, 'active'),
      gte(membership.endDate, sql`current_date`),
    ))
    .limit(1)

  return rows[0] ?? null
}

export async function historyForCustomer(ctx: Ctx, customerId: string) {
  return db
    .select({
      id: membership.id,
      planName: membershipPlan.name,
      tier: membershipPlan.tier,
      status: membership.status,
      startDate: membership.startDate,
      endDate: membership.endDate,
    })
    .from(membership)
    .innerJoin(membershipPlan, eq(membershipPlan.id, membership.planId))
    .innerJoin(customer, eq(customer.id, membership.customerId))
    .where(and(
      eq(membership.customerId, customerId),
      eq(customer.franchiseId, ctx.franchiseId),
    ))
    .orderBy(desc(membership.startDate))
}

/** Everything this member has actually spent, newest first. */
export async function redemptionsForMembership(ctx: Ctx, membershipId: string) {
  return db
    .select({
      id: membershipRedemption.id,
      kind: membershipRedemption.kind,
      amount: membershipRedemption.amount,
      serviceName: service.name,
      invoiceId: membershipRedemption.invoiceId,
      createdAt: membershipRedemption.createdAt,
    })
    .from(membershipRedemption)
    .innerJoin(membership, eq(membership.id, membershipRedemption.membershipId))
    .innerJoin(customer, eq(customer.id, membership.customerId))
    .leftJoin(service, eq(service.id, membershipRedemption.serviceId))
    .where(and(
      eq(membershipRedemption.membershipId, membershipId),
      eq(customer.franchiseId, ctx.franchiseId),
    ))
    .orderBy(desc(membershipRedemption.createdAt))
}

/**
 * Sells a membership OUTSIDE a bill.
 *
 * The normal path is a line on an invoice, which is how the fee reaches
 * revenue. This exists for a correction or a backfill, and takes the same
 * counter snapshot so the two routes cannot diverge.
 */
export async function sell(ctx: Ctx, input: {
  customerId: string
  planId: string
  branchId: string
  startDate: string
  endDate: string
  freeHaircuts: number
  standardPicks: number
  premiumPicks: number
}) {
  const [row] = await db.insert(membership).values({
    customerId: input.customerId,
    planId: input.planId,
    branchId: input.branchId,
    status: 'active',
    startDate: input.startDate,
    endDate: input.endDate,
    haircutsRemaining: input.freeHaircuts,
    standardPicksRemaining: input.standardPicks,
    premiumPicksRemaining: input.premiumPicks,
  }).returning()
  return row!
}

/**
 * Cancels a membership.
 *
 * Scoped to the caller's own branch as well as their franchise. Franchise
 * scoping alone let an Owner cancel a plan sold at another branch, taking away
 * benefits a customer had paid for somewhere the Owner has no authority.
 */
export async function cancel(ctx: Ctx, id: string) {
  const rows = await db
    .select({ id: membership.id })
    .from(membership)
    .innerJoin(customer, eq(customer.id, membership.customerId))
    .where(and(
      eq(membership.id, id),
      eq(customer.franchiseId, ctx.franchiseId),
      ctx.branchId ? eq(membership.branchId, ctx.branchId) : undefined,
    ))
    .limit(1)

  if (!rows[0]) return null

  const [row] = await db.update(membership)
    .set({ status: 'cancelled', updatedAt: new Date() })
    .where(eq(membership.id, id))
    .returning()
  return row ?? null
}

/** Everything sold at a branch, for the memberships page. */
export async function listMemberships(
  ctx: Ctx,
  branchId: string | null,
  status?: 'active' | 'expired' | 'cancelled',
) {
  return db
    .select({
      id: membership.id,
      customerId: membership.customerId,
      customerName: customer.name,
      customerPhone: customer.phone,
      planName: membershipPlan.name,
      tier: membershipPlan.tier,
      status: membership.status,
      startDate: membership.startDate,
      endDate: membership.endDate,
      branchId: membership.branchId,
      haircutsRemaining: membership.haircutsRemaining,
      standardPicksRemaining: membership.standardPicksRemaining,
      premiumPicksRemaining: membership.premiumPicksRemaining,
      billDiscountUsed: membership.billDiscountUsed,
      /**
       * The TIER's one-time bill benefit, so a screen can tell "not used yet"
       * apart from "this tier never had one". Only Royal carries it; without
       * this, every Silver and Gold member advertised a benefit they were
       * never sold.
       */
      billDiscountAmount: membershipPlan.billDiscountAmount,
    })
    .from(membership)
    .innerJoin(customer, eq(customer.id, membership.customerId))
    .innerJoin(membershipPlan, eq(membershipPlan.id, membership.planId))
    .where(and(
      eq(customer.franchiseId, ctx.franchiseId),
      branchId ? eq(membership.branchId, branchId) : undefined,
      status ? eq(membership.status, status) : undefined,
    ))
    .orderBy(desc(membership.startDate))
}

/**
 * Flips memberships whose end date has passed. Run nightly.
 *
 * Unused benefits die with the membership - there is no rollover, by design.
 * Returns the affected customer ids so the caller can re-segment them.
 */
export async function expireOverdue(now = new Date()) {
  const rows = await db
    .update(membership)
    .set({ status: 'expired', updatedAt: now })
    .where(and(
      eq(membership.status, 'active'),
      lt(membership.endDate, sql`current_date`),
    ))
    .returning({ id: membership.id, customerId: membership.customerId })

  return rows
}
