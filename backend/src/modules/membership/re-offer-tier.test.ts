import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { and, eq } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import { franchise, membershipPlan } from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import * as service from './membership.service.js'
import * as repo from './membership.repo.js'

/**
 * WITHDRAWING A TIER MUST NOT BE A ONE-WAY DOOR.
 *
 * `membership_plan_tier_uq` spans (franchise_id, tier) and does not consider
 * deleted_at, while withdrawing a tier is a SOFT delete - the row stays. So a
 * plain insert works exactly once per tier, forever: withdraw Silver and the
 * salon could never sell Silver again, because recreating it collided with the
 * row still sitting there.
 *
 * That is not hypothetical. The first real salon provisioned on this platform
 * withdrew its Silver tier and had no way back.
 */

const F = '00000000-0000-4000-e400-00000000d001'

const owner: Ctx = {
  userId: '00000000-0000-4000-e400-00000000d011',
  franchiseId: F, branchId: null, role: 'super_owner',
  email: 'owner@tier.test', staffId: null,
}

async function cleanup() {
  await db.delete(membershipPlan).where(eq(membershipPlan.franchiseId, F))
  await db.delete(franchise).where(eq(franchise.id, F))
}

before(async () => {
  await cleanup()
  await db.insert(franchise).values({ id: F, name: 'Tier Test Salon' })
})

after(async () => {
  await cleanup()
  await closeDb()
})

test('a tier can be created when none exists', async () => {
  const row = await service.createPlan(owner, {
    tier: 'silver', name: 'Silver', price: '349.00',
  })
  assert.equal(row.tier, 'silver')
  assert.equal(row.deletedAt, null)
})

test('creating a tier that is already live is refused, not overwritten', async () => {
  await assert.rejects(
    () => service.createPlan(owner, { tier: 'silver', name: 'Silver Again', price: '999.00' }),
    /already the live silver plan/i,
    'a second live plan of the same tier was allowed',
  )

  const [live] = await db.select().from(membershipPlan)
    .where(and(eq(membershipPlan.franchiseId, F), eq(membershipPlan.tier, 'silver')))
  assert.equal(live!.price, '349.00', 'the live plan was silently repriced')
})

test('a WITHDRAWN tier can be offered again, with new figures', async () => {
  const [before_] = await db.select().from(membershipPlan)
    .where(and(eq(membershipPlan.franchiseId, F), eq(membershipPlan.tier, 'silver')))

  await service.deletePlan(owner, before_!.id)

  const [withdrawn] = await db.select().from(membershipPlan)
    .where(eq(membershipPlan.id, before_!.id))
  assert.notEqual(withdrawn!.deletedAt, null, 'withdrawing should soft-delete, not remove')

  /*
   * THE CASE THAT USED TO BE IMPOSSIBLE. Without resurrection this throws a
   * raw unique-constraint violation from Postgres, and the salon can never sell
   * this tier again.
   */
  const again = await service.createPlan(owner, {
    tier: 'silver', name: 'Silver', price: '399.00', freeHaircuts: 1,
  })

  assert.equal(again.deletedAt, null, 'the tier came back withdrawn')
  assert.equal(again.price, '399.00', 'the new price was not applied')
  assert.equal(again.freeHaircuts, 1)

  /*
   * The SAME row, resurrected - not a second one. A duplicate would leave the
   * existing members of this tier pointing at a plan nobody can see, and their
   * benefits resolve through this row.
   */
  assert.equal(again.id, before_!.id, 'a duplicate row was created instead of re-offering')

  const all = await db.select().from(membershipPlan)
    .where(and(eq(membershipPlan.franchiseId, F), eq(membershipPlan.tier, 'silver')))
  assert.equal(all.length, 1, 'more than one silver row now exists for this salon')
})

test('a re-offered tier is visible to the counter again', async () => {
  const plans = await repo.listPlans(owner)
  assert.ok(
    plans.some((p) => p.tier === 'silver'),
    'the re-offered tier is not in the list the counter sells from',
  )
})
