import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { eq, sql } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import {
  appUser, branch, customer, franchise, invoice, invoiceItem, service,
  serviceCategory, whatsappMessage,
} from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import { exportForSubject, setMarketingConsent } from './customer.repo.js'
import { audienceFor } from '../whatsapp/whatsapp.repo.js'

/**
 * DATA PRINCIPAL RIGHTS.
 *
 * Three properties are worth a test here, and they are the three that would
 * otherwise be believed rather than checked:
 *
 * 1. An access request returns EVERYTHING, not just the profile. An export that
 *    quietly omits a table is a wrong answer that looks like a right one.
 * 2. Withdrawing marketing consent actually stops messages - including when an
 *    operator hand-picks the audience, which is the path by which an opted-out
 *    customer would really get messaged again.
 * 3. Neither reaches across a franchise.
 */

const F1 = '00000000-0000-4000-b000-00000000f001'
const F2 = '00000000-0000-4000-b000-00000000f002'
const B1 = '00000000-0000-4000-b000-00000000f011'
const B2 = '00000000-0000-4000-b000-00000000f012'
const U1 = '00000000-0000-4000-b000-00000000f021'
const CAT = '00000000-0000-4000-b000-00000000f031'
const SVC = '00000000-0000-4000-b000-00000000f032'

const SUBJECT = '00000000-0000-4000-b000-00000000f041'
const QUIET = '00000000-0000-4000-b000-00000000f042'
const OTHER = '00000000-0000-4000-b000-00000000f043'
/** No opt-in ever recorded. Must never appear in a campaign audience. */
const NEVER_ASKED = '00000000-0000-4000-b000-00000000f044'

const INV = '00000000-0000-4000-b000-00000000f051'
const LINE = '00000000-0000-4000-b000-00000000f052'
const MSG = '00000000-0000-4000-b000-00000000f053'

const ctx1: Ctx = {
  userId: U1, franchiseId: F1, branchId: null, role: 'super_owner',
  email: 'owner@rights.test', staffId: null,
}
const ctx2: Ctx = { ...ctx1, franchiseId: F2 }

async function cleanup() {
  await db.delete(whatsappMessage).where(eq(whatsappMessage.id, MSG))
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
    { id: F1, name: 'Rights Test One' },
    { id: F2, name: 'Rights Test Two' },
  ])
  await db.insert(branch).values([
    { id: B1, franchiseId: F1, name: 'RG One', code: 'RGO01', address: 'x', phone: '9000000011' },
    { id: B2, franchiseId: F2, name: 'RG Two', code: 'RGT01', address: 'y', phone: '9000000012' },
  ])
  await db.insert(appUser).values({
    id: U1, franchiseId: F1, branchId: B1, email: 'owner@rights.test',
    name: 'Rights Owner', role: 'super_owner',
  })
  await db.insert(serviceCategory).values({ id: CAT, franchiseId: F1, name: 'RG Cat', sortOrder: 1 })
  await db.insert(service).values({
    id: SVC, franchiseId: F1, categoryId: CAT, name: 'RG Cut',
    gender: 'unisex', price: '600.00',
  })

  await db.insert(customer).values([
    {
      id: SUBJECT, franchiseId: F1, name: 'Asha Subject', phone: '9222200001',
      gender: 'female', category: 'regular', totalVisits: 4, totalSpent: '2400.00',
      // A campaign audience now REQUIRES a recorded opt-in, so a fixture
      // without one is in no audience and would make these tests vacuous.
      marketingOptInAt: new Date('2026-08-01T09:00:00.000Z'),
      marketingOptInSource: 'counter',
    },
    {
      id: QUIET, franchiseId: F1, name: 'Quiet Please', phone: '9222200002',
      gender: 'male', category: 'regular', totalVisits: 2, totalSpent: '1200.00',
      marketingOptInAt: new Date('2026-08-01T09:00:00.000Z'),
      marketingOptInSource: 'counter',
    },
    {
      id: NEVER_ASKED, franchiseId: F1, name: 'Never Asked', phone: '9222200004',
      gender: 'male', category: 'regular',
    },
    {
      id: OTHER, franchiseId: F2, name: 'Other Tenant', phone: '9222200003',
      gender: 'female', category: 'regular',
    },
  ])

  await db.insert(invoice).values({
    id: INV, franchiseId: F1, branchId: B1, customerId: SUBJECT,
    invoiceNumber: 'RGO01-000001', createdBy: U1,
    subtotal: '600.00', discountAmount: '0', totalAmount: '600.00',
    paymentMethod: 'upi', status: 'completed',
  })
  await db.insert(invoiceItem).values({
    id: LINE, invoiceId: INV, itemType: 'service', serviceId: SVC,
    name: 'RG Cut', quantity: 1, unitPrice: '600.00',
    lineTotal: '600.00', commissionAmount: '30.00',
  })
  await db.insert(whatsappMessage).values({
    id: MSG, branchId: B1, customerId: SUBJECT, phone: '9222200001',
    messageType: 'marketing', status: 'sent', body: 'Monsoon offer',
  })
})

after(async () => {
  await cleanup()
  await closeDb()
})

test('an access request returns the whole record, not just the profile', async () => {
  const data = await exportForSubject(ctx1, SUBJECT)
  assert.ok(data, 'export returned nothing')

  assert.equal(data.profile.name, 'Asha Subject')
  assert.equal(data.profile.phone, '9222200001')

  // Every table that names this person has to be represented. An export that
  // silently drops one is a wrong answer wearing the shape of a right one.
  assert.equal(data.invoices.length, 1, 'the bill is missing from the export')
  assert.equal(data.invoices[0]?.invoiceNumber, 'RGO01-000001')
  assert.equal(data.invoices[0]?.items.length, 1, 'the bill has no line items')
  assert.equal(data.invoices[0]?.items[0]?.name, 'RG Cut')
  assert.equal(data.whatsappMessages.length, 1, 'the message history is missing')
  assert.equal(data.whatsappMessages[0]?.body, 'Monsoon offer')
})

test('line items are nested under their bill, not left as a flat list', async () => {
  // This goes to a person, so it has to read as a record rather than a dump.
  const data = await exportForSubject(ctx1, SUBJECT)
  const item = data?.invoices[0]?.items[0] as Record<string, unknown> | undefined
  assert.ok(item)
  assert.ok(!('invoiceId' in item), 'the join key leaked into the exported line')
})

test('an access request cannot read another franchise', async () => {
  assert.equal(await exportForSubject(ctx1, OTHER), null)
  // And the same id does resolve from its own franchise, so the check above is
  // about scoping rather than about a missing row.
  assert.ok(await exportForSubject(ctx2, OTHER))
})

test('withdrawing consent stops a campaign reaching them', async () => {
  /*
   * An UNFILTERED audience, deliberately not `{ category: 'regular' }`.
   *
   * `recategoriseCustomers()` is a nightly job that rewrites `category` and
   * `isActive` for every customer in the database with no franchise filter -
   * correct for a nightly sweep, and it means recategorise.test.ts reclassifies
   * these fixtures out from under this file when the two run concurrently. The
   * property being tested is the opt-out filter, not segmentation, so it should
   * not be resting on a column another test mutates.
   */
  const before = await audienceFor(ctx1, {})
  assert.ok(before.map((c) => c.id).includes(QUIET), 'fixture is not in the audience to begin with')

  await setMarketingConsent(ctx1, QUIET, 'opted_out', 'counter')

  const after = await audienceFor(ctx1, {})
  assert.ok(!after.map((c) => c.id).includes(QUIET), 'an opted-out customer is still in the audience')
})

test('the opt-out beats a hand-picked audience', async () => {
  /*
   * The case that matters. Filtering a segment is easy to get right; naming a
   * customer explicitly is the path by which someone who asked to be left alone
   * gets messaged anyway, so the filter has to apply even then.
   */
  const picked = await audienceFor(ctx1, { customerIds: [QUIET, SUBJECT] })
  const ids = picked.map((c) => c.id)

  assert.ok(!ids.includes(QUIET), 'naming the customer directly bypassed their opt-out')
  assert.ok(ids.includes(SUBJECT), 'the opt-out removed somebody who never opted out')
})

test('consent can be restored', async () => {
  await setMarketingConsent(ctx1, QUIET, 'opted_in', 'counter')
  const audience = await audienceFor(ctx1, {})
  assert.ok(audience.map((c) => c.id).includes(QUIET))
})

test('consent cannot be changed across a franchise', async () => {
  assert.equal(await setMarketingConsent(ctx1, OTHER, 'opted_out', 'counter'), null)

  const [row] = await db.select().from(customer).where(eq(customer.id, OTHER))
  assert.equal(row?.marketingOptOutAt, null, 'F1 changed F2\'s customer')
})

test('a customer who never opted in is in no campaign audience', async () => {
  /*
   * THE CONTROL THAT PROTECTS THE WHATSAPP NUMBER.
   *
   * Meta's Business Messaging Policy requires the sender to hold evidence the
   * individual agreed to be messaged, and is explicit that handing a phone
   * number over at a counter is not that. Messaging people who never agreed is
   * the pattern of blocks that gets a business number restricted.
   */
  const audience = await audienceFor(ctx1, {})
  assert.ok(
    !audience.map((c) => c.id).includes(NEVER_ASKED),
    'a customer with no recorded opt-in was included in a marketing audience',
  )

  // And naming them explicitly does not get past it either.
  const picked = await audienceFor(ctx1, { customerIds: [NEVER_ASKED] })
  assert.equal(picked.length, 0, 'hand-picking bypassed the opt-in requirement')
})

test('an opt-out clears a prior opt-in rather than sitting alongside it', async () => {
  /*
   * Two timestamps together are a STATE, not a history. Leaving both set would
   * pin the derived status to opted_out for good, so a later opt-in would look
   * accepted on screen while sending nothing.
   */
  const { marketingStatus } = await import('./customer.repo.js')

  await setMarketingConsent(ctx1, SUBJECT, 'opted_out', 'counter')
  let [row] = await db.select().from(customer).where(eq(customer.id, SUBJECT))
  assert.equal(row?.marketingOptInAt, null, 'the old opt-in survived an opt-out')
  assert.equal(marketingStatus(row!), 'opted_out')

  await setMarketingConsent(ctx1, SUBJECT, 'opted_in', 'counter')
  ;[row] = await db.select().from(customer).where(eq(customer.id, SUBJECT))
  assert.equal(row?.marketingOptOutAt, null, 'the old opt-out survived an opt-in')
  assert.equal(marketingStatus(row!), 'opted_in')
})
