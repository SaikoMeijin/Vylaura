import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { eq } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import {
  appUser, branch, customer, franchise, inventoryItem, inventoryTransaction, invoice,
  invoiceItem, product,
} from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import { voidInvoice } from './billing.repo.js'

/**
 * TWO VOIDS OF ONE BILL REVERSE IT ONCE.
 *
 * A double-click, or two people at two screens. Both voids read the bill as
 * 'completed' before either had written, both passed the "already voided"
 * check, and both handed back the stock and took the visit off the customer -
 * so the shelf showed stock that does not exist and the customer's spend went
 * below what they actually paid. The void now locks the bill row first.
 */

const F = '00000000-0000-4000-b000-0000000cf001'
const B = '00000000-0000-4000-b000-0000000cf011'
const U = '00000000-0000-4000-b000-0000000cf021'
const C = '00000000-0000-4000-b000-0000000cf031'
const P = '00000000-0000-4000-b000-0000000cf041'
const ITEM = '00000000-0000-4000-b000-0000000cf051'
const INV = '00000000-0000-4000-b000-0000000cf061'
const LINE = '00000000-0000-4000-b000-0000000cf071'

const ctx: Ctx = {
  userId: U, franchiseId: F, branchId: B, role: 'owner',
  email: 'owner@void-race.test', staffId: null,
}

async function cleanup() {
  await db.delete(inventoryTransaction).where(eq(inventoryTransaction.inventoryItemId, ITEM))
  await db.delete(invoiceItem).where(eq(invoiceItem.id, LINE))
  await db.delete(invoice).where(eq(invoice.id, INV))
  await db.delete(inventoryItem).where(eq(inventoryItem.id, ITEM))
  await db.delete(product).where(eq(product.id, P))
  await db.delete(customer).where(eq(customer.id, C))
  await db.delete(appUser).where(eq(appUser.id, U))
  await db.delete(branch).where(eq(branch.id, B))
  await db.delete(franchise).where(eq(franchise.id, F))
}

before(async () => {
  await cleanup()
  await db.insert(franchise).values({ id: F, name: 'Void Race Salon' })
  await db.insert(branch).values({
    id: B, franchiseId: F, name: 'VR One', code: 'VRC01', address: 'x', phone: '9000000081',
  })
  await db.insert(appUser).values({
    id: U, franchiseId: F, branchId: B, email: ctx.email, name: 'VR Owner', role: 'owner',
  })
  await db.insert(customer).values({
    id: C, franchiseId: F, name: 'Void Race Customer', phone: '9123470001', gender: 'male',
    totalVisits: 1, totalSpent: '500.00',
  })
  await db.insert(product).values({
    id: P, franchiseId: F, name: 'VR Serum', costPrice: '100.00', sellingPrice: '250.00',
  })
  await db.insert(inventoryItem).values({ id: ITEM, branchId: B, productId: P, currentStock: 10 })
  await db.insert(invoice).values({
    id: INV, franchiseId: F, branchId: B, customerId: C,
    invoiceNumber: 'VRC01-000001', createdBy: U,
    subtotal: '500.00', discountAmount: '0', totalAmount: '500.00',
    paymentMethod: 'cash', status: 'completed',
  })
  await db.insert(invoiceItem).values({
    id: LINE, invoiceId: INV, itemType: 'product', productId: P,
    name: 'VR Serum', quantity: 2, unitPrice: '250.00', lineTotal: '500.00', commissionAmount: '0',
  })
})

after(async () => {
  try {
    await cleanup()
  } finally {
    await closeDb()
  }
})

test('two simultaneous voids reverse the bill exactly once', async () => {
  const outcomes = await Promise.allSettled([
    voidInvoice(ctx, INV, 'customer changed their mind'),
    voidInvoice(ctx, INV, 'customer changed their mind'),
  ])

  const won = outcomes.filter((o) => o.status === 'fulfilled')
  const refused = outcomes.filter((o) => o.status === 'rejected') as PromiseRejectedResult[]
  assert.equal(won.length, 1, 'both voids went through')
  assert.match(String(refused[0]?.reason?.message), /already voided/)

  const [item] = await db.select().from(inventoryItem).where(eq(inventoryItem.id, ITEM))
  assert.equal(item?.currentStock, 12, 'the stock was handed back twice')

  const reversals = await db.select().from(inventoryTransaction)
    .where(eq(inventoryTransaction.inventoryItemId, ITEM))
  assert.equal(reversals.length, 1)

  const [person] = await db.select().from(customer).where(eq(customer.id, C))
  assert.equal(person?.totalVisits, 0)
  assert.equal(Number(person?.totalSpent), 0)
})
