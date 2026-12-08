import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { eq, isNull } from 'drizzle-orm'
import { closeDb, db } from '../db/client.js'
import { appUser, branch, customer, franchise, invoice } from '../db/schema/index.js'
import { recategoriseCustomers } from './handlers.js'

/**
 * THE NIGHTLY RE-CATEGORISATION ACTUALLY COUNTS VISITS.
 *
 * This exists because it once did not, silently, for as long as the job had
 * been running. The visit count came from a correlated subquery built with a
 * `sql` template, and drizzle rendered its columns unqualified:
 *
 *     where "customer_id" = "id"
 *
 * Both names resolved against the subquery's own table, so it compared
 * invoice.customer_id to invoice.id, matched nothing, and returned 0 for every
 * customer. No error, no warning - nobody was ever promoted to Regular, and
 * the only reason anyone had that badge was the post-billing re-segment taking
 * a different code path.
 *
 * A unit test could not have caught it. This one talks to the database.
 */

const PHONE = '9' + String(Date.now()).slice(-9)
let customerId = ''
const invoiceIds: string[] = []

/*
 * ITS OWN FRANCHISE, BRANCH AND BILLER.
 *
 * This used to take an unordered `limit(1)` over every active branch, which is
 * fine alone and wrong the moment another test file runs beside it: node's test
 * runner executes files concurrently, so the row it picked could be a fixture
 * belonging to another suite, archived or deleted by that suite's cleanup part
 * way through this one. The result was a suite that passed on its own and
 * failed perhaps one run in three, which is the worst kind of test to leave
 * behind for somebody working without help.
 *
 * Fixed ids, seeded here, torn down after. Nothing shared.
 */
const F = '00000000-0000-4000-9000-000000009001'
const B = '00000000-0000-4000-9000-000000009011'
const U = '00000000-0000-4000-9000-000000009021'

before(async () => {
  await db.delete(appUser).where(eq(appUser.id, U))
  await db.delete(branch).where(eq(branch.id, B))
  await db.delete(franchise).where(eq(franchise.id, F))

  await db.insert(franchise).values({ id: F, name: 'Recategorise Test Chain' })
  await db.insert(branch).values({
    id: B, franchiseId: F, name: 'RC Main', code: 'RCM01',
    address: 'x', phone: '9000000051',
  })
  await db.insert(appUser).values({
    id: U, franchiseId: F, branchId: B, email: 'biller@recategorise.test',
    name: 'RC Biller', role: 'owner',
  })
})

test('recategorise: two visits in the window makes someone Regular', async () => {
  const b = { id: B, franchiseId: F }
  const biller = { id: U }

  const [c] = await db.insert(customer).values({
    franchiseId: b.franchiseId,
    name: 'Recategorise Test',
    phone: PHONE,
    gender: 'male',
    category: 'new',
    totalVisits: 2,
    lastVisitAt: new Date(),
  }).returning()
  customerId = c!.id

  // Two completed bills, both inside the three-month window.
  for (const days of [1, 20]) {
    const at = new Date(Date.now() - days * 86_400_000)
    const [inv] = await db.insert(invoice).values({
      franchiseId: b.franchiseId,
      branchId: b.id,
      customerId,
      invoiceNumber: `TEST-${randomUUID().slice(0, 8)}`,
      createdBy: biller.id,
      subtotal: '100.00',
      totalAmount: '100.00',
      paymentMethod: 'cash',
      status: 'completed',
      createdAt: at,
    }).returning()
    invoiceIds.push(inv!.id)
  }

  await recategoriseCustomers()

  const [after1] = await db.select().from(customer).where(eq(customer.id, customerId))
  assert.equal(after1!.category, 'regular', 'two visits in the window is Regular')
  assert.equal(after1!.isActive, true)

  // Push both bills outside the window: no recent visits, so they lapse.
  const longAgo = new Date(Date.now() - 200 * 86_400_000)
  for (const id of invoiceIds) {
    await db.update(invoice).set({ createdAt: longAgo }).where(eq(invoice.id, id))
  }
  await db.update(customer).set({ lastVisitAt: longAgo }).where(eq(customer.id, customerId))

  await recategoriseCustomers()

  const [after2] = await db.select().from(customer).where(eq(customer.id, customerId))
  assert.equal(after2!.category, 'new', 'no recent visits is no longer Regular')
  assert.equal(after2!.isActive, false, 'and lapsed after three months')
})

test('recategorise: nobody is assigned the retired VIP category', async () => {
  await recategoriseCustomers()
  const rows = await db
    .select({ category: customer.category })
    .from(customer)
    .where(isNull(customer.deletedAt))

  assert.ok(
    rows.every((r) => r.category !== 'vip'),
    'VIP was retired - value is expressed by the membership tier instead',
  )
})

after(async () => {
  for (const id of invoiceIds) await db.delete(invoice).where(eq(invoice.id, id))
  if (customerId) await db.delete(customer).where(eq(customer.id, customerId))
  await db.delete(appUser).where(eq(appUser.id, U))
  await db.delete(branch).where(eq(branch.id, B))
  await db.delete(franchise).where(eq(franchise.id, F))
  await closeDb()
})
