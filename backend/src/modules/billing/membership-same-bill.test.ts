import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import {
  appUser, branch, customer, discountRule, invoice, invoiceItem, membership,
  membershipPlan, membershipRedemption, service, staff,
} from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import * as billing from './billing.service.js'

/**
 * JOINING AND REDEEMING ON ONE BILL.
 *
 * A customer who buys a membership at the counter expects to use it there and
 * then. Requiring a second invoice for the free haircut they have just paid
 * for is the kind of friction that makes a receptionist stop selling the thing.
 *
 * The awkward part is ordering: the benefits are priced before the membership
 * row exists, so the redemption ledger has to be written against a row created
 * later in the same transaction. That is what this proves.
 */

const PHONE = '9' + String(Date.now()).slice(-9)
let customerId = ''
let invoiceId = ''

test('e2e: buy a membership and spend its benefit on the same bill', async () => {
  /**
   * Pin to a franchise that actually sells memberships, oldest first.
   *
   * "The first branch with no deletedAt" is not deterministic. isolation.test.ts
   * seeds a franchise and two branches of its own, node --test runs files
   * concurrently, and this lookup could land on one of those fixtures - whose
   * franchise has no membership plans, so the test then died on an unrelated
   * "cannot read properties of undefined". Choosing the PLAN first and a branch
   * inside its franchise second cannot pick a mismatched pair.
   */
  const gold = (await db.select().from(membershipPlan)
    .where(eq(membershipPlan.tier, 'gold'))
    .orderBy(asc(membershipPlan.createdAt)).limit(1))[0]!
  const b = (await db.select().from(branch)
    .where(and(eq(branch.franchiseId, gold.franchiseId), isNull(branch.deletedAt)))
    .orderBy(asc(branch.createdAt)).limit(1))[0]!
  const biller = (await db.select().from(appUser)
    .where(and(eq(appUser.franchiseId, b.franchiseId), isNull(appUser.deletedAt))).limit(1))[0]!
  const anyStaff = (await db.select().from(staff)
    .where(and(eq(staff.branchId, b.id), isNull(staff.deletedAt), eq(staff.isActive, true))).limit(1))[0]!
  const cut = (await db.select().from(service)
    .where(and(eq(service.franchiseId, b.franchiseId), eq(service.isBasicHaircut, true), isNull(service.deletedAt)))
    .orderBy(asc(service.price)).limit(1))[0]!

  /**
   * Switch off every discount this franchise has configured.
   *
   * The totals below are membership arithmetic and nothing else, so whatever
   * offers the salon happens to be running must not reach them. Sending an
   * empty list meant this test quietly depended on the dev database having no
   * live rule at the moment it ran.
   */
  const noDiscounts = (
    await db.select({ id: discountRule.id }).from(discountRule)
      .where(eq(discountRule.franchiseId, b.franchiseId))
  ).map((r) => r.id)

  const [c] = await db.insert(customer).values({
    franchiseId: b.franchiseId, name: 'Same Bill Test', phone: PHONE, gender: 'male',
  }).returning()
  customerId = c!.id

  const ctx: Ctx = {
    userId: biller.id,
    franchiseId: b.franchiseId,
    branchId: b.id,
    role: 'owner',
    email: 'e2e@test.local',
    staffId: null,
  }

  const basket = {
    customerId,
    items: [
      { type: 'membership', planId: gold.id, quantity: 1 },
      { type: 'service', serviceId: cut.id, quantity: 1, staffId: anyStaff.id, useBenefit: true },
    ],
    removedDiscountRuleIds: noDiscounts,
  }

  // ---- the quote already prices the benefit ------------------------------
  const quote = await billing.quote(ctx, basket as never)

  const covered = Math.min(Number(cut.price), Number(gold.haircutAllowance))
  assert.equal(
    Number(quote.benefitTotal), covered,
    'the plan being bought grants its benefit on this same bill',
  )
  assert.equal(quote.lines.find((l) => l.serviceId === cut.id)!.benefitKind, 'haircut')

  // Fee is charged in full; only the haircut is covered.
  assert.equal(
    Number(quote.total),
    Number(gold.price) + Number(cut.price) - covered,
  )

  // ---- and the invoice ties the redemption to the new membership ---------
  const created = await billing.createInvoice(
    ctx, { ...basket, paymentMethod: 'cash', expectedTotal: quote.total } as never, randomUUID(),
  )
  invoiceId = created.invoice.id

  const [mem] = await db.select().from(membership).where(eq(membership.customerId, customerId))
  assert.ok(mem, 'the membership was created')
  assert.equal(
    mem!.haircutsRemaining, gold.freeHaircuts - 1,
    'the benefit spent on this bill came out of the new membership',
  )

  const ledger = await db.select().from(membershipRedemption)
    .where(eq(membershipRedemption.invoiceId, invoiceId))
  assert.equal(ledger.length, 1)
  assert.equal(ledger[0]!.membershipId, mem!.id, 'ledger points at the membership just created')
  assert.equal(ledger[0]!.kind, 'haircut')

  // ---- voiding unwinds both, in the right order --------------------------
  await billing.voidInvoice(ctx, invoiceId, 'e2e same-bill reversal')

  const [afterVoid] = await db.select().from(membership).where(eq(membership.id, mem!.id))
  assert.equal(afterVoid!.status, 'cancelled', 'the membership goes with the bill that sold it')
  assert.equal(
    (await db.select().from(membershipRedemption).where(eq(membershipRedemption.invoiceId, invoiceId))).length,
    0,
    'and its redemptions are removed',
  )
})

after(async () => {
  if (customerId) {
    const mems = await db.select({ id: membership.id }).from(membership)
      .where(eq(membership.customerId, customerId))
    for (const m of mems) {
      await db.delete(membershipRedemption).where(eq(membershipRedemption.membershipId, m.id))
    }
    await db.delete(membership).where(eq(membership.customerId, customerId))
    if (invoiceId) {
      await db.delete(invoiceItem).where(eq(invoiceItem.invoiceId, invoiceId))
      await db.delete(invoice).where(eq(invoice.id, invoiceId))
    }
    await db.delete(customer).where(eq(customer.id, customerId))
  }
  await closeDb()
})
