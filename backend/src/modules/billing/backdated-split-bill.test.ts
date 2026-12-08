import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import {
  appUser, branch, customer, discountRule, invoice, invoiceItem, service, staff,
} from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import { localDateTime, todayLocal } from '../../lib/period.js'
import * as billing from './billing.service.js'
import * as staffService from '../staff/staff.service.js'

/**
 * A MISSED BILL, PAID TWO WAYS.
 *
 * Both halves of this are about money landing where somebody will later go
 * looking for it. A backdated bill has to join the day it actually happened -
 * not the day it was typed - or a day that already reconciled silently stops
 * reconciling. A split has to record what was really in the drawer and what
 * really came through UPI, because that is the pair of figures counted at
 * closing time.
 *
 * The rules themselves are covered in tender-and-backdating.test.ts. This is
 * the round trip: what reaches the database, and what the staff breakdown
 * makes of it afterwards.
 */

const PHONE = '9' + String(Date.now()).slice(-9)
let customerId = ''
let invoiceId = ''

/** Calendar arithmetic on a YYYY-MM-DD, rolling months and years correctly. */
function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const shifted = new Date(Date.UTC(y!, m! - 1, d! + days))
  return [
    shifted.getUTCFullYear(),
    String(shifted.getUTCMonth() + 1).padStart(2, '0'),
    String(shifted.getUTCDate()).padStart(2, '0'),
  ].join('-')
}

test('e2e: a missed bill lands on its own date, split across cash and UPI', async () => {
  /*
   * Same fixture strategy as membership-same-bill.test.ts: pick the SERVICE
   * first and a branch inside its franchise second, so a concurrently-running
   * test file's seeded franchise can never supply a mismatched pair.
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
    .where(and(eq(staff.branchId, b.id), isNull(staff.deletedAt), eq(staff.isActive, true))).limit(1))[0]!

  // Whatever offers this franchise happens to be running must not reach the
  // arithmetic below - these figures are about tender and dates, nothing else.
  const noDiscounts = (
    await db.select({ id: discountRule.id }).from(discountRule)
      .where(eq(discountRule.franchiseId, b.franchiseId))
  ).map((r) => r.id)

  const [c] = await db.insert(customer).values({
    franchiseId: b.franchiseId, name: 'Backdate Test', phone: PHONE, gender: 'male',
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

  /* Three days back at a fixed hour - a day the salon has already counted. */
  const backdate = { date: addDays(todayLocal(), -3), time: '15:20' }

  const basket = {
    customerId,
    items: [{ type: 'service', serviceId: cut.id, quantity: 1, staffId: anyStaff.id }],
    removedDiscountRuleIds: noDiscounts,
    backdate,
  }

  // ---- the quote is priced as of THAT day, not today ----------------------
  const quote = await billing.quote(ctx, basket as never)
  assert.equal(Number(quote.total), Number(cut.price))

  // ---- split the total, deliberately not down the middle ------------------
  const totalPaise = Math.round(Number(quote.total) * 100)
  const cashPaise = Math.floor(totalPaise / 3)
  const upiPaise = totalPaise - cashPaise
  const money = (p: number) => (p / 100).toFixed(2)

  const created = await billing.createInvoice(ctx, {
    ...basket,
    paymentSplit: { cash: money(cashPaise), upi: money(upiPaise), card: '0.00' },
    expectedTotal: quote.total,
  } as never, randomUUID())
  invoiceId = created.invoice.id

  const [row] = await db.select().from(invoice).where(eq(invoice.id, invoiceId))

  // ---- the date -----------------------------------------------------------
  assert.equal(
    row!.createdAt.getTime(),
    localDateTime(backdate.date, backdate.time).getTime(),
    'createdAt is the salon-local moment entered, so the bill joins that day',
  )
  assert.ok(row!.enteredAt, 'and enteredAt records that it was keyed in later')
  assert.ok(
    row!.enteredAt!.getTime() > row!.createdAt.getTime(),
    'entered after it happened, which is the whole point',
  )
  assert.equal(
    created.invoice.paymentSplit !== null, true,
    'the created invoice comes back carrying its split',
  )

  // ---- the split ----------------------------------------------------------
  assert.deepEqual(row!.paymentSplit, {
    cash: money(cashPaise), upi: money(upiPaise), card: '0.00',
  })
  assert.equal(
    row!.paymentMethod, 'upi',
    'paymentMethod carries the LARGEST share, so every existing filter still finds this bill',
  )
  assert.equal(
    Math.round(Number(row!.paymentSplit!.cash) * 100) +
      Math.round(Number(row!.paymentSplit!.upi) * 100) +
      Math.round(Number(row!.paymentSplit!.card) * 100),
    Math.round(Number(row!.totalAmount) * 100),
    'the parts add up to the bill, to the paisa',
  )

  // ---- the customer's last visit did not move backwards -------------------
  const [afterBill] = await db.select().from(customer).where(eq(customer.id, customerId))
  assert.ok(
    afterBill!.lastVisitAt!.getTime() >= row!.createdAt.getTime(),
    'a backdated bill never drags lastVisitAt behind a later, real visit',
  )

  // ---- and it reaches the staff member who did the work -------------------
  const breakdown = await staffService.servicesPerformed(ctx, anyStaff.id, {} as never)
  const line = breakdown.rows.find((r) => r.serviceId === cut.id)
  assert.ok(line, 'the service appears in the all-time breakdown')
  assert.ok(line!.times >= 1)
  assert.ok(
    Math.round(Number(breakdown.totals.revenue) * 100) >=
      Math.round(Number(cut.price) * 100),
    'and its revenue is counted',
  )
})

test('a split that does not add up is refused before anything is written', async () => {
  const before = (await db.select({ id: invoice.id }).from(invoice)).length

  await assert.rejects(() => billing.createInvoice(
    { userId: 'u', franchiseId: 'f', branchId: 'b', role: 'owner', email: 'x@y.z', staffId: null },
    {
      items: [],
      removedDiscountRuleIds: [],
      paymentSplit: { cash: '1.00', upi: '1.00', card: '0.00' },
      expectedTotal: '500.00',
    } as never,
    randomUUID(),
  ))

  assert.equal(
    (await db.select({ id: invoice.id }).from(invoice)).length, before,
    'nothing was written',
  )
})

after(async () => {
  if (invoiceId) {
    await db.delete(invoiceItem).where(eq(invoiceItem.invoiceId, invoiceId))
    await db.delete(invoice).where(eq(invoice.id, invoiceId))
  }
  if (customerId) await db.delete(customer).where(eq(customer.id, customerId))
  await closeDb()
})
