import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { and, eq, sql } from 'drizzle-orm'
import { closeDb, db } from '../db/client.js'
import {
  appUser, auditLog, branch, customer, franchise, invoice, invoiceItem, service,
  serviceCategory, whatsappMessage,
} from '../db/schema/index.js'
import type { Ctx } from '../lib/context.js'
import { anonymise, dueForErasure, findById } from '../modules/customer/customer.repo.js'
import { eraseCustomer, runRetention } from './retention.js'

/**
 * ERASURE MUST NOT COST THE BUSINESS ITS BOOKS.
 *
 * This is the test that matters here. Erasing a customer has to remove the
 * person and leave every rupee exactly where it was: the invoice, its lines,
 * the commission on them, and the totals every report is built from. An
 * implementation that "erased" by deleting the customer row would either
 * orphan the bill or silently rewrite last year's revenue, and both are the
 * kind of fault nobody notices until the accounts do not reconcile.
 *
 * The second thing it proves is that erasure respects the tenant boundary. It
 * is the most destructive operation in the system, so a franchise reaching
 * into another's customers here would be worse than a read leak.
 */

const F1 = '00000000-0000-4000-a000-00000000e001'
const F2 = '00000000-0000-4000-a000-00000000e002'
const B1 = '00000000-0000-4000-a000-00000000e011'
const B2 = '00000000-0000-4000-a000-00000000e012'
const U1 = '00000000-0000-4000-a000-00000000e021'
const CAT = '00000000-0000-4000-a000-00000000e031'
const SVC = '00000000-0000-4000-a000-00000000e032'

/** Long-gone customer in F1: the one erasure is performed on. */
const OLD = '00000000-0000-4000-a000-00000000e041'
/** Recent customer in F1: must be left alone. */
const RECENT = '00000000-0000-4000-a000-00000000e042'
/** Customer in F2: must be unreachable from F1. */
const OTHER = '00000000-0000-4000-a000-00000000e043'
/**
 * Long dormant, and never erased by any test in this file.
 *
 * The dry-run test needs somebody genuinely overdue still standing at the
 * moment it runs, otherwise it asserts that nothing happened to nobody and
 * would pass against an implementation that erased everything.
 */
const DORMANT = '00000000-0000-4000-a000-00000000e044'

const INV = '00000000-0000-4000-a000-00000000e051'
const LINE = '00000000-0000-4000-a000-00000000e052'
/** A bill message to the customer about to be erased, and one to a bystander. */
const MSG_ERASED = '00000000-0000-4000-a000-00000000e061'
const MSG_KEPT = '00000000-0000-4000-a000-00000000e062'

const ctx1: Ctx = {
  userId: U1, franchiseId: F1, branchId: null, role: 'super_owner',
  email: 'owner@retention.test', staffId: null,
}
const ctx2: Ctx = { ...ctx1, franchiseId: F2 }

const NOW = new Date('2026-09-03T12:00:00.000Z')
const LONG_AGO = new Date('2023-01-10T09:00:00.000Z')

async function cleanup() {
  await db.delete(auditLog).where(sql`${auditLog.franchiseId} in (${F1}, ${F2})`)
  await db.delete(whatsappMessage).where(sql`${whatsappMessage.id} in (${MSG_ERASED}, ${MSG_KEPT})`)
  await db.delete(invoiceItem).where(eq(invoiceItem.id, LINE))
  await db.delete(invoice).where(eq(invoice.id, INV))
  await db.delete(customer).where(sql`${customer.franchiseId} in (${F1}, ${F2})`)
  await db.delete(service).where(eq(service.id, SVC))
  await db.delete(serviceCategory).where(eq(serviceCategory.id, CAT))
  await db.delete(appUser).where(eq(appUser.id, U1))
  await db.delete(branch).where(sql`${branch.id} in (${B1}, ${B2})`)
  await db.delete(franchise).where(sql`${franchise.id} in (${F1}, ${F2})`)
}

before(async () => {
  await cleanup()

  await db.insert(franchise).values([
    { id: F1, name: 'Retention Test One' },
    { id: F2, name: 'Retention Test Two' },
  ])
  await db.insert(branch).values([
    { id: B1, franchiseId: F1, name: 'RT One Main', code: 'RTO01', address: 'x', phone: '9000000001' },
    { id: B2, franchiseId: F2, name: 'RT Two Main', code: 'RTT01', address: 'y', phone: '9000000002' },
  ])
  await db.insert(appUser).values({
    id: U1, franchiseId: F1, branchId: B1, email: 'owner@retention.test',
    name: 'Retention Owner', role: 'super_owner',
  })
  await db.insert(serviceCategory).values({
    id: CAT, franchiseId: F1, name: 'RT Category', sortOrder: 1,
  })
  await db.insert(service).values({
    id: SVC, franchiseId: F1, categoryId: CAT, name: 'RT Haircut',
    gender: 'unisex', price: '500.00',
  })

  await db.insert(customer).values([
    {
      id: OLD, franchiseId: F1, name: 'Long Gone', phone: '9111100001',
      gender: 'female', totalVisits: 3, totalSpent: '1500.00',
      firstVisitAt: LONG_AGO, lastVisitAt: LONG_AGO, createdAt: LONG_AGO,
    },
    {
      id: RECENT, franchiseId: F1, name: 'Still Coming', phone: '9111100002',
      gender: 'male', totalVisits: 5, totalSpent: '2500.00',
      firstVisitAt: LONG_AGO, lastVisitAt: new Date('2026-08-20T09:00:00.000Z'),
    },
    {
      id: OTHER, franchiseId: F2, name: 'Other Franchise', phone: '9111100003',
      gender: 'female', totalVisits: 1, totalSpent: '500.00',
      firstVisitAt: LONG_AGO, lastVisitAt: LONG_AGO, createdAt: LONG_AGO,
    },
    {
      id: DORMANT, franchiseId: F1, name: 'Long Dormant', phone: '9111100004',
      gender: 'male', totalVisits: 2, totalSpent: '900.00',
      firstVisitAt: LONG_AGO, lastVisitAt: LONG_AGO, createdAt: LONG_AGO,
    },
  ])

  // A real bill for the customer about to be erased.
  await db.insert(invoice).values({
    id: INV, franchiseId: F1, branchId: B1, customerId: OLD,
    invoiceNumber: 'RTO01-000001', createdBy: U1,
    subtotal: '500.00', discountAmount: '0', totalAmount: '500.00',
    paymentMethod: 'cash', status: 'completed', createdAt: LONG_AGO,
  })
  await db.insert(invoiceItem).values({
    id: LINE, invoiceId: INV, itemType: 'service', serviceId: SVC,
    name: 'RT Haircut', quantity: 1, unitPrice: '500.00',
    lineTotal: '500.00', commissionAmount: '25.00',
  })

  await db.insert(whatsappMessage).values([
    {
      id: MSG_ERASED, branchId: B1, customerId: OLD, invoiceId: INV, phone: '9111100001',
      messageType: 'utility', templateName: 'bill_with_review_link',
      body: 'Bill RTO01-000001 for Rs 500.00', status: 'delivered', externalId: 'wamid.erase-me',
    },
    {
      id: MSG_KEPT, branchId: B1, customerId: RECENT, phone: '9111100002',
      messageType: 'utility', templateName: 'bill_with_review_link',
      body: 'Bill for Still Coming', status: 'delivered', externalId: 'wamid.keep-me',
    },
  ])
})

after(async () => {
  await cleanup()
  await closeDb()
})

test('the bill, its lines and its commission survive erasure untouched', async () => {
  const before = await db.select().from(invoice).where(eq(invoice.id, INV))
  const beforeLines = await db.select().from(invoiceItem).where(eq(invoiceItem.id, LINE))

  const erased = await anonymise(ctx1, OLD, NOW)
  assert.ok(erased, 'erasure returned nothing')

  const after = await db.select().from(invoice).where(eq(invoice.id, INV))
  const afterLines = await db.select().from(invoiceItem).where(eq(invoiceItem.id, LINE))

  // The whole point: the money is byte-for-byte where it was.
  assert.deepEqual(after, before, 'the invoice changed during erasure')
  assert.deepEqual(afterLines, beforeLines, 'the invoice lines changed during erasure')

  // Including the link back to the row, so the bill is not orphaned.
  assert.equal(after[0]?.customerId, OLD)
  assert.equal(afterLines[0]?.commissionAmount, '25.00')
})

test('the person is gone from the row', async () => {
  const [row] = await db.select().from(customer).where(eq(customer.id, OLD))
  assert.ok(row)

  assert.notEqual(row.name, 'Long Gone')
  assert.notEqual(row.phone, '9111100001')
  assert.ok(row.phone.startsWith('ANON-'), `phone was not anonymised: ${row.phone}`)
  assert.ok(row.anonymisedAt, 'anonymisedAt was not set')
  assert.ok(row.deletedAt, 'the row was not withdrawn from operational lists')

  // The behavioural profile goes with the identity. The same figures survive
  // on the invoices, where they belong.
  assert.equal(row.totalVisits, 0)
  assert.equal(row.totalSpent, '0.00')
  assert.equal(row.isActive, false)

  /*
   * The visit DATES stay, and that is deliberate rather than an oversight.
   * See the note in anonymise(): two revenue reports join erased customers in
   * and bucket on `first_visit_at`, so nulling it made their revenue count as
   * neither new nor returning and the split silently stopped adding up.
   */
  assert.ok(row.firstVisitAt, 'first_visit_at was nulled; the revenue split will not add up')
  assert.ok(row.lastVisitAt, 'last_visit_at was nulled')
})

test("erasure takes the person out of their WhatsApp messages too", async () => {
  /*
   * The message log is a second copy of the number. Before this, an erased
   * customer's real number and bill text stayed in it, shown by the messages
   * list next to "Erased customer".
   */
  const [msg] = await db.select().from(whatsappMessage).where(eq(whatsappMessage.id, MSG_ERASED))
  assert.ok(msg?.phone.startsWith('ANON-'), `the real number survived erasure: ${msg?.phone}`)
  assert.equal(msg?.body, null, 'the message text survived erasure')
  // That a message was sent is not personal data, and the delivery webhook still matches on it.
  assert.equal(msg?.status, 'delivered')
  assert.equal(msg?.externalId, 'wamid.erase-me')

  const [kept] = await db.select().from(whatsappMessage).where(eq(whatsappMessage.id, MSG_KEPT))
  assert.equal(kept?.phone, '9111100002', "another customer's message was touched")
  assert.equal(kept?.body, 'Bill for Still Coming')
})

test('the new-against-returning revenue split still adds up after an erasure', async () => {
  /*
   * THE REGRESSION THIS TEST EXISTS TO CATCH.
   *
   * `newVsReturning` joins customer to invoice WITHOUT a `deleted_at` filter,
   * correctly, because an erased customer's bills are still revenue and
   * dropping them would rewrite history. It then buckets every bill on
   * `first_visit_at`.
   *
   * Blanking that column made the erased customer's money match neither
   * `>= start` nor `< start`. It vanished from both buckets while staying in
   * the period total: a report that no longer adds up, with nothing to say so.
   *
   * The baseline is revenue from bills THAT HAVE A CUSTOMER, not total
   * revenue. Anonymous walk-ins carry a null `customer_id` and are excluded
   * from the split by design, so comparing against the period total would fail
   * for an unrelated reason and prove nothing.
   */
  const { newVsReturning } = await import('../modules/reports/reports.repo.js')

  const from = new Date('2023-01-01T00:00:00.000Z')
  const to = new Date('2026-12-31T00:00:00.000Z')

  const split = await newVsReturning(ctx1, B1, from, to)

  const attributed = await db
    .select({ total: sql<string>`coalesce(sum(${invoice.totalAmount}), 0)::text` })
    .from(invoice)
    .where(and(
      eq(invoice.branchId, B1),
      eq(invoice.status, 'completed'),
      sql`${invoice.customerId} is not null`,
    ))

  const expected = Number(attributed[0]?.total ?? 0)
  const halves = Number(split.newRevenue) + Number(split.returningRevenue)

  assert.ok(expected > 0, 'no attributed revenue in the period, so this proves nothing')
  assert.equal(
    halves.toFixed(2), expected.toFixed(2),
    'new plus returning revenue no longer equals revenue from bills with a customer',
  )
})

test('the erased phone is not a dialable number', async () => {
  const [row] = await db.select().from(customer).where(eq(customer.id, OLD))
  /*
   * A 10-digit placeholder would be indistinguishable from a real number and
   * could collide with a real person's in another franchise. The replacement
   * must be impossible to mistake for a contact.
   */
  assert.ok(row)
  assert.doesNotMatch(row.phone, /^[6-9][0-9]{9}$/)
})

test('an erased customer disappears from every scoped read', async () => {
  assert.equal(await findById(ctx1, OLD), null)
})

test('erasure cannot reach into another franchise', async () => {
  const attempt = await anonymise(ctx1, OTHER, NOW)
  assert.equal(attempt, null, 'F1 erased a customer belonging to F2')

  const [row] = await db.select().from(customer).where(eq(customer.id, OTHER))
  assert.equal(row?.name, 'Other Franchise')
  assert.equal(row?.phone, '9111100003')
  assert.equal(row?.anonymisedAt, null)
})

test('erasing the same customer twice is a no-op, not a second erasure', async () => {
  // scope() filters deletedAt, so the row is already invisible. The caller
  // cannot tell this apart from "not in your franchise", which is correct.
  assert.equal(await anonymise(ctx1, OLD, NOW), null)
})

test('a customer still coming in is not due for erasure', async () => {
  const due = await dueForErasure(ctx1, 12, 100, NOW)
  const ids = due.map((d) => d.id)

  assert.ok(!ids.includes(RECENT), 'an active customer was listed for erasure')
  // OLD is already anonymised by the tests above, so it is excluded too.
  assert.ok(!ids.includes(OLD), 'an already-erased customer was listed again')
})

test('due-for-erasure never crosses the franchise boundary', async () => {
  // F2's customer last visited in 2023 and is long overdue on any period, so
  // if scoping were broken it would appear here.
  const due = await dueForErasure(ctx1, 1, 100, NOW)
  assert.ok(!due.map((d) => d.id).includes(OTHER), 'F1 was offered F2\'s customer')

  // And it is genuinely overdue when asked from its own franchise, which is
  // what makes the assertion above meaningful rather than vacuous.
  const dueForF2 = await dueForErasure(ctx2, 1, 100, NOW)
  assert.ok(dueForF2.map((d) => d.id).includes(OTHER))
})

test('the cap limits how many one run can erase', async () => {
  const due = await dueForErasure(ctx2, 1, 1, NOW)
  assert.ok(due.length <= 1)
})

test('an erasure on request is recorded with no personal data in the entry', async () => {
  const erased = await eraseCustomer(ctx2, OTHER, 'data principal request', NOW)
  assert.ok(erased, 'erasure on request returned nothing')

  const entries = await db.select().from(auditLog).where(and(
    eq(auditLog.franchiseId, F2),
    eq(auditLog.action, 'customer.anonymised'),
  ))
  assert.equal(entries.length, 1)

  const entry = entries[0]!
  assert.equal(entry.entityId, OTHER)
  assert.equal(entry.actorId, null, 'a background writer should record no user')

  /*
   * The entry proves WHICH record was erased and when. It must not carry the
   * data that was just erased, or the audit log quietly becomes the copy that
   * defeats the erasure.
   */
  const serialised = JSON.stringify(entry)
  assert.ok(!serialised.includes('Other Franchise'), 'the erased name is in the audit entry')
  assert.ok(!serialised.includes('9111100003'), 'the erased phone is in the audit entry')
})

/**
 * INERT UNTIL SOMEBODY DECIDES.
 *
 * The scheduled job is wired and runs nightly, so the only thing standing
 * between it and every long-dormant customer record is the configuration. These
 * assert that both switches genuinely hold, because "it does nothing by
 * default" is a claim that has to be checked rather than believed.
 */

test('with no retention period configured, nothing is examined or changed', async () => {
  const result = await runRetention(NOW, { months: undefined, enforce: true, maxPerRun: 500 })

  // enforce:true above is deliberate: even with enforcement ON, an unset period
  // must stop the job dead. The two switches are not a single toggle.
  assert.equal(result.configured, false)
  assert.equal(result.due, 0)
  assert.equal(result.erased, 0)

  const [row] = await db.select().from(customer).where(eq(customer.id, RECENT))
  assert.equal(row?.name, 'Still Coming')
  assert.equal(row?.anonymisedAt, null)
})

test('with a period set but enforcement off, it reports and changes nothing', async () => {
  // One month, so every fixture customer with an old last visit is overdue.
  const result = await runRetention(NOW, { months: 1, enforce: false, maxPerRun: 500 })

  assert.equal(result.configured, true)
  assert.equal(result.enforced, false)
  assert.ok(result.due > 0, 'the dry run found nobody, so it proves nothing')
  assert.equal(result.erased, 0, 'a dry run erased somebody')

  // The overdue customer it just counted is still entirely intact.
  const [dormant] = await db.select().from(customer).where(eq(customer.id, DORMANT))
  assert.equal(dormant?.name, 'Long Dormant')
  assert.equal(dormant?.phone, '9111100004')
  assert.equal(dormant?.anonymisedAt, null)
  assert.equal(dormant?.deletedAt, null)

  // And the recent customer is untouched either way.
  const [row] = await db.select().from(customer).where(eq(customer.id, RECENT))
  assert.equal(row?.name, 'Still Coming')
  assert.equal(row?.anonymisedAt, null)
})

test('the shipped configuration is inert', async () => {
  /*
   * Reads the real environment rather than an override. If somebody sets
   * RETENTION_CUSTOMER_INACTIVE_MONTHS in .env without meaning to, this fails
   * and says so, which is the entire point of asserting it.
   */
  const result = await runRetention(NOW)
  assert.equal(
    result.configured, false,
    'RETENTION_CUSTOMER_INACTIVE_MONTHS is set in this environment; erasure is armed',
  )
  assert.equal(result.erased, 0)
})
