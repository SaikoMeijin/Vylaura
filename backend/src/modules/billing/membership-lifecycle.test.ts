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
 * END TO END, against the real dev database.
 *
 * The pricing engine is unit-tested to death in membership-benefits.test.ts.
 * What this proves is the plumbing that unit tests cannot: that a plan sold on
 * a bill really becomes a membership, that redeeming really decrements the
 * counters and writes the ledger, and that voiding really hands it all back.
 *
 * Cleans up after itself.
 */

const PHONE = '9' + String(Date.now()).slice(-9)
let customerId = ''
const invoiceIds: string[] = []

test('e2e: sell a membership on a bill, spend it, then void it back', async () => {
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
  const anyStaff = (await db.select().from(staff)
    .where(and(eq(staff.branchId, b.id), isNull(staff.deletedAt))).limit(1))[0]!
  const cut = (await db.select().from(service)
    .where(and(eq(service.franchiseId, b.franchiseId), eq(service.isBasicHaircut, true), isNull(service.deletedAt)))
    .orderBy(asc(service.price)).limit(1))[0]!

  /**
   * Switch off every discount this franchise has configured.
   *
   * The totals below are membership arithmetic and nothing else, so whatever
   * offers the salon happens to be running must not reach them. Sending an
   * empty list meant this test quietly depended on the dev database having no
   * live rule at the moment it ran - it would have started failing the day
   * somebody added an off-peak window, with an error pointing at memberships.
   *
   * Ids that are not currently live are harmless: the server intersects this
   * list with the rules actually applicable at billing time.
   */
  const noDiscounts = (
    await db.select({ id: discountRule.id }).from(discountRule)
      .where(eq(discountRule.franchiseId, b.franchiseId))
  ).map((r) => r.id)

  const [c] = await db.insert(customer).values({
    franchiseId: b.franchiseId, name: 'E2E Membership Test', phone: PHONE, gender: 'male',
  }).returning()
  customerId = c!.id

  // Any user in this franchise can stand in as the person ringing it up.
  const biller = (await db.select({ id: appUser.id }).from(appUser)
    .where(and(eq(appUser.franchiseId, b.franchiseId), isNull(appUser.deletedAt))).limit(1))[0]!

  const ctx: Ctx = {
    userId: biller.id,
    franchiseId: b.franchiseId,
    branchId: b.id,
    role: 'owner',
    email: 'e2e@test.local',
    staffId: null,
  }

  // ---- 1. Sell Gold on a bill -------------------------------------------
  const sale = await billing.createInvoice(ctx, {
    customerId,
    items: [{ type: 'membership', planId: gold.id, quantity: 1 }],
    removedDiscountRuleIds: noDiscounts,
    paymentMethod: 'cash',
    expectedTotal: gold.price,
  } as never, randomUUID())
  invoiceIds.push(sale.invoice.id)

  assert.equal(sale.invoice.totalAmount, gold.price, 'membership fee reaches the bill')

  const [mem] = await db.select().from(membership).where(eq(membership.customerId, customerId))
  assert.ok(mem, 'the sale created a membership')
  assert.equal(mem!.haircutsRemaining, gold.freeHaircuts)
  assert.equal(mem!.standardPicksRemaining, gold.standardPicks)
  assert.equal(mem!.invoiceId, sale.invoice.id, 'membership is tied to the bill that sold it')

  // 60 days, counted in calendar days.
  const days = Math.round(
    (Date.parse(`${mem!.endDate}T00:00:00Z`) - Date.parse(`${mem!.startDate}T00:00:00Z`)) / 86_400_000,
  )
  assert.equal(days, gold.durationDays, 'runs for the plan duration')

  // ---- 2. Redeem a free haircut on a second bill -------------------------
  const quote = await billing.quote(ctx, {
    customerId,
    items: [{ type: 'service', serviceId: cut.id, quantity: 1, staffId: anyStaff.id, useBenefit: true }],
    removedDiscountRuleIds: noDiscounts,
  } as never)

  const covered = Math.min(Number(cut.price), Number(gold.haircutAllowance))
  assert.equal(Number(quote.benefitTotal), covered, 'benefit covers up to the allowance')
  assert.equal(quote.lines[0]!.benefitKind, 'haircut')

  const redeem = await billing.createInvoice(ctx, {
    customerId,
    items: [{ type: 'service', serviceId: cut.id, quantity: 1, staffId: anyStaff.id, useBenefit: true }],
    removedDiscountRuleIds: noDiscounts,
    paymentMethod: 'cash',
    expectedTotal: quote.total,
  } as never, randomUUID())
  invoiceIds.push(redeem.invoice.id)

  const [afterRedeem] = await db.select().from(membership).where(eq(membership.id, mem!.id))
  assert.equal(afterRedeem!.haircutsRemaining, gold.freeHaircuts - 1, 'counter decremented')

  const ledger = await db.select().from(membershipRedemption)
    .where(eq(membershipRedemption.invoiceId, redeem.invoice.id))
  assert.equal(ledger.length, 1, 'redemption recorded in the ledger')
  assert.equal(ledger[0]!.kind, 'haircut')
  assert.equal(ledger[0]!.serviceId, cut.id)
  assert.ok(ledger[0]!.invoiceItemId, 'ledger row points at the actual invoice line')

  const [line] = await db.select().from(invoiceItem)
    .where(eq(invoiceItem.id, ledger[0]!.invoiceItemId!))
  assert.equal(Number(line!.benefitAmount), covered, 'the line explains the benefit')

  // ---- 3. Void the redemption bill - the benefit comes back -------------
  await billing.voidInvoice(ctx, redeem.invoice.id, 'e2e reversal check')

  const [afterVoid] = await db.select().from(membership).where(eq(membership.id, mem!.id))
  assert.equal(afterVoid!.haircutsRemaining, gold.freeHaircuts, 'benefit restored by the void')
  const ledgerAfter = await db.select().from(membershipRedemption)
    .where(eq(membershipRedemption.invoiceId, redeem.invoice.id))
  assert.equal(ledgerAfter.length, 0, 'ledger rows removed with the void')

  // ---- 4. Void the SALE - the membership is cancelled --------------------
  await billing.voidInvoice(ctx, sale.invoice.id, 'e2e reversal check')
  const [cancelled] = await db.select().from(membership).where(eq(membership.id, mem!.id))
  assert.equal(cancelled!.status, 'cancelled', 'voiding the sale cancels the membership')

  console.log('  e2e: sale -> redeem -> void -> void all behaved')
})

after(async () => {
  if (customerId) {
    await db.delete(membershipRedemption).where(
      eq(membershipRedemption.membershipId,
        (await db.select({ id: membership.id }).from(membership)
          .where(eq(membership.customerId, customerId)))[0]?.id ?? '00000000-0000-0000-0000-000000000000'),
    ).catch(() => {})
    await db.delete(membership).where(eq(membership.customerId, customerId))
    for (const id of invoiceIds) {
      await db.delete(invoiceItem).where(eq(invoiceItem.invoiceId, id))
      await db.delete(invoice).where(eq(invoice.id, id))
    }
    await db.delete(customer).where(eq(customer.id, customerId))
  }
  await closeDb()
})
