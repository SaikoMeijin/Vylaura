import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import {
  appUser, branch, customer, discountRule, invoice, invoiceItem, service, staff,
} from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import * as billing from './billing.service.js'
import * as staffService from '../staff/staff.service.js'
import * as customerService from '../customer/customer.service.js'

/**
 * A TIPPED BILL, ALL THE WAY THROUGH.
 *
 * pricing.test / tips.test prove the arithmetic in isolation. This proves the
 * round trip: that the tip is written to the line, stays out of the invoice
 * total and the commission, and then surfaces in the two places somebody
 * actually looks for it - what the stylist took home, and what the customer
 * has given over time.
 *
 * The failure this guards against is the quiet one. A tip folded into
 * totalAmount inflates the day's revenue, the month's report and the salon's
 * tax position, and every screen would go on looking completely normal.
 */

const PHONE = '9' + String(Date.now()).slice(-9)
const TIP = '150.00'
let customerId = ''
let invoiceId = ''

test('e2e: a tip reaches the stylist and the customer, but never the bill', async () => {
  /*
   * Same fixture strategy as the other e2e files: pick the SERVICE first and a
   * branch inside its franchise second, so a concurrently-running test file's
   * seeded franchise can never supply a mismatched pair.
   */
  const cut = (await db.select().from(service)
    .where(and(
      eq(service.isActive, true),
      eq(service.isPriceVariable, false),
      isNull(service.deletedAt),
    ))
    .orderBy(asc(service.createdAt)).limit(1))[0]!
  const b = (await db.select().from(branch)
    .where(and(eq(branch.franchiseId, cut.franchiseId), isNull(branch.deletedAt)))
    .orderBy(asc(branch.createdAt)).limit(1))[0]!
  const biller = (await db.select().from(appUser)
    .where(and(eq(appUser.franchiseId, b.franchiseId), isNull(appUser.deletedAt))).limit(1))[0]!
  const anyStaff = (await db.select().from(staff)
    .where(and(
      eq(staff.branchId, b.id), isNull(staff.deletedAt), eq(staff.isActive, true),
    )).limit(1))[0]!

  // Whatever offers this franchise happens to be running must not reach the
  // arithmetic below - this file is about the tip and nothing else.
  const noDiscounts = (
    await db.select({ id: discountRule.id }).from(discountRule)
      .where(eq(discountRule.franchiseId, b.franchiseId))
  ).map((r) => r.id)

  const [c] = await db.insert(customer).values({
    franchiseId: b.franchiseId, name: 'Tip Test', phone: PHONE, gender: 'male',
  }).returning()
  customerId = c!.id

  const ctx: Ctx = {
    userId: biller.id,
    franchiseId: b.franchiseId,
    branchId: b.id,
    role: 'owner',
    email: 'e2e-tips@test.local',
    staffId: null,
  }

  const basket = {
    customerId,
    items: [{
      type: 'service',
      serviceId: cut.id,
      quantity: 1,
      staffId: anyStaff.id,
      tipAmount: TIP,
    }],
    removedDiscountRuleIds: noDiscounts,
  }

  // ---- the quote: the tip is reported, and it is NOT in the total ----------
  const quote = await billing.quote(ctx, basket as never)
  assert.equal(
    Number(quote.total), Number(cut.price),
    'the bill is the service price - a tip never inflates what is charged',
  )
  assert.equal(quote.tipTotal, TIP)
  assert.equal(
    Math.round(Number(quote.amountCollected) * 100),
    Math.round(Number(cut.price) * 100) + Math.round(Number(TIP) * 100),
    'amountCollected is the one figure to ask the customer for',
  )

  const created = await billing.createInvoice(ctx, {
    ...basket,
    paymentMethod: 'cash',
    expectedTotal: quote.total,
  } as never, randomUUID())
  invoiceId = created.invoice.id

  // ---- what was actually written ------------------------------------------
  const [row] = await db.select().from(invoice).where(eq(invoice.id, invoiceId))
  assert.equal(
    Number(row!.totalAmount), Number(cut.price),
    'the stored total excludes the tip - reports and tax are built on this',
  )
  assert.equal(Number(row!.subtotal), Number(cut.price))

  const lines = await db.select().from(invoiceItem)
    .where(eq(invoiceItem.invoiceId, invoiceId))
  assert.equal(lines.length, 1)
  assert.equal(lines[0]!.tipAmount, TIP, 'the tip is on the line, with its staff')
  assert.equal(lines[0]!.staffId, anyStaff.id)
  assert.equal(
    Number(lines[0]!.lineTotal), Number(cut.price),
    'and it is not inside lineTotal either',
  )

  // Commission on the service alone. This is the expensive mistake: paying a
  // percentage of a tip the salon never received.
  const expectedCommission = Math.round(
    Math.round(Number(cut.price) * 100) * Number(anyStaff.commissionRate) / 100,
  )
  assert.equal(
    Math.round(Number(lines[0]!.commissionAmount) * 100),
    expectedCommission,
    'commission is taken on the service, never on the tip',
  )

  // ---- the customer's spend did not absorb the tip -------------------------
  const [afterBill] = await db.select().from(customer).where(eq(customer.id, customerId))
  assert.equal(
    Number(afterBill!.totalSpent), Number(cut.price),
    'totalSpent is what the SALON took; the tip went to the stylist',
  )

  // ---- and it surfaces where somebody goes looking for it ------------------
  const breakdown = await staffService.servicesPerformed(ctx, anyStaff.id, {} as never)
  assert.ok(
    Math.round(Number(breakdown.totals.tips) * 100) >= Math.round(Number(TIP) * 100),
    'the stylist breakdown shows what they took in tips',
  )

  const profile = await customerService.getById(ctx, customerId)
  assert.equal(
    profile.tipsGiven, TIP,
    'and the customer record shows what they have given',
  )
})

test('voiding a tipped bill takes the tip back with it', async () => {
  const cut = (await db.select().from(invoiceItem)
    .where(eq(invoiceItem.invoiceId, invoiceId)).limit(1))[0]!
  const [row] = await db.select().from(invoice).where(eq(invoice.id, invoiceId))

  const ctx: Ctx = {
    userId: row!.createdBy,
    franchiseId: row!.franchiseId,
    branchId: row!.branchId,
    role: 'owner',
    email: 'e2e-tips@test.local',
    staffId: null,
  }

  await billing.voidInvoice(ctx, invoiceId, 'e2e tip reversal check')

  /*
   * Nothing had to be written to make this true, which is the point of
   * deriving tips rather than keeping a counter: every read filters on
   * status = 'completed', so a void simply stops counting it. A stored
   * counter would be one more thing a void has to remember to reverse.
   */
  const profile = await customerService.getById(ctx, customerId)
  assert.equal(
    profile.tipsGiven, '0.00',
    'a voided bill takes its tip out of the customer total',
  )

  const breakdown = await staffService.servicesPerformed(ctx, cut.staffId!, {} as never)
  const line = breakdown.rows.find((r) => r.serviceId === cut.serviceId)
  const stillCounted = line ? Math.round(Number(line.tips) * 100) : 0
  assert.ok(
    stillCounted === 0 || stillCounted < Math.round(Number(TIP) * 100),
    'and out of the stylist total',
  )
})

after(async () => {
  // Leave the database as it was found. The invoice is voided rather than
  // deleted everywhere else in the product, but a test fixture is not a real
  // sale and must not sit in the register skewing anyone's figures.
  if (invoiceId) {
    await db.delete(invoiceItem).where(eq(invoiceItem.invoiceId, invoiceId))
    await db.delete(invoice).where(eq(invoice.id, invoiceId))
  }
  if (customerId) {
    await db.delete(customer).where(eq(customer.id, customerId))
  }
  await closeDb()
})
