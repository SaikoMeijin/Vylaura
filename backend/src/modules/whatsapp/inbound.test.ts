import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { eq, sql } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import { auditLog, branch, customer, franchise, whatsappMessage } from '../../db/schema/index.js'
import { isStopRequest, parseInboundMessages } from './whatsapp.client.js'
import { applyInboundWebhook } from './whatsapp.service.js'

/**
 * A CUSTOMER WHO REPLIES STOP MUST ACTUALLY BE UNSUBSCRIBED.
 *
 * The webhook only ever read `value.statuses`, so an inbound message was
 * received, acknowledged with a 200, and thrown away. Meta's policy requires
 * opt-outs to be honoured, and a run of blocks from people who asked to be left
 * alone is the fastest way to get a business number restricted.
 *
 * Two failure modes matter and pull in opposite directions: missing a genuine
 * STOP, and unsubscribing somebody who said the opposite. The second is worse,
 * because it is silent and the customer never learns they stopped hearing from
 * a salon they wanted to hear from.
 */

const F1 = '00000000-0000-4000-e000-00000000d001'
const F2 = '00000000-0000-4000-e000-00000000d002'
const B1 = '00000000-0000-4000-e000-00000000d011'
const B2 = '00000000-0000-4000-e000-00000000d012'
const C1 = '00000000-0000-4000-e000-00000000d021'
/** Same phone number, a customer of a DIFFERENT salon that never messaged them. */
const C2 = '00000000-0000-4000-e000-00000000d022'
const MSG = '00000000-0000-4000-e000-00000000d031'

const PHONE = '9333300001'
/** A number BOTH salons have messaged: salon One first, salon Two later. */
const SHARED_PHONE = '9333300002'
const SHARED_FROM = '919333300002'
const C3 = '00000000-0000-4000-e000-00000000d023'
const C4 = '00000000-0000-4000-e000-00000000d024'
const MSG_ONE = '00000000-0000-4000-e000-00000000d032'
const MSG_TWO = '00000000-0000-4000-e000-00000000d033'
/** How Meta reports it: country code, no separators. */
const FROM = '919333300001'

function webhook(text: string, from = FROM) {
  return {
    entry: [{ changes: [{ value: { messages: [{ from, type: 'text', text: { body: text } }] } }] }],
  }
}

async function cleanup() {
  // Honouring a stop request writes an audit entry, and audit_log references
  // franchise - so it has to go first or the franchise delete fails.
  await db.delete(auditLog).where(sql`${auditLog.franchiseId} in (${F1}, ${F2})`)
  await db.delete(whatsappMessage).where(sql`${whatsappMessage.id} in (${MSG}, ${MSG_ONE}, ${MSG_TWO})`)
  await db.delete(customer).where(sql`${customer.id} in (${C1}, ${C2}, ${C3}, ${C4})`)
  await db.delete(branch).where(sql`${branch.id} in (${B1}, ${B2})`)
  await db.delete(franchise).where(sql`${franchise.id} in (${F1}, ${F2})`)
}

before(async () => {
  await cleanup()
  await db.insert(franchise).values([
    { id: F1, name: 'Inbound Salon One' },
    { id: F2, name: 'Inbound Salon Two' },
  ])
  await db.insert(branch).values([
    { id: B1, franchiseId: F1, name: 'IB One', code: 'IBO01', address: 'x', phone: '9000000041' },
    { id: B2, franchiseId: F2, name: 'IB Two', code: 'IBT01', address: 'y', phone: '9000000042' },
  ])
  await db.insert(customer).values([
    {
      id: C1, franchiseId: F1, name: 'Replies Stop', phone: PHONE, gender: 'female',
      marketingOptInAt: new Date('2026-08-01T09:00:00.000Z'), marketingOptInSource: 'counter',
    },
    {
      id: C2, franchiseId: F2, name: 'Same Number Elsewhere', phone: PHONE, gender: 'female',
      marketingOptInAt: new Date('2026-08-01T09:00:00.000Z'), marketingOptInSource: 'counter',
    },
  ])
  // Salon One messaged them. Salon Two never did.
  await db.insert(whatsappMessage).values({
    id: MSG, branchId: B1, customerId: C1, phone: PHONE,
    messageType: 'marketing', status: 'delivered', body: 'Monsoon offer',
  })

  const optedIn = { marketingOptInAt: new Date('2026-08-01T09:00:00.000Z'), marketingOptInSource: 'counter' }
  await db.insert(customer).values([
    { id: C3, franchiseId: F1, name: 'Both Salons', phone: SHARED_PHONE, gender: 'male', ...optedIn },
    { id: C4, franchiseId: F2, name: 'Both Salons', phone: SHARED_PHONE, gender: 'male', ...optedIn },
  ])
  await db.insert(whatsappMessage).values([
    {
      id: MSG_ONE, branchId: B1, customerId: C3, phone: SHARED_PHONE, externalId: 'wamid.salon-one',
      messageType: 'marketing', status: 'delivered', body: 'Salon One offer',
      createdAt: new Date('2026-09-01T10:00:00.000Z'),
    },
    {
      id: MSG_TWO, branchId: B2, customerId: C4, phone: SHARED_PHONE, externalId: 'wamid.salon-two',
      messageType: 'utility', status: 'delivered', body: 'Salon Two bill',
      createdAt: new Date('2026-09-01T11:00:00.000Z'),
    },
  ])
})

async function resetShared() {
  await db.update(customer)
    .set({ marketingOptOutAt: null, marketingOptInAt: new Date(), marketingOptInSource: 'counter' })
    .where(sql`${customer.id} in (${C3}, ${C4})`)
}

async function optedOut(id: string) {
  const [row] = await db.select().from(customer).where(eq(customer.id, id))
  return row?.marketingOptOutAt !== null && row?.marketingOptOutAt !== undefined
}

after(async () => {
  await cleanup()
  await closeDb()
})

test('a stop reply is recognised in the shapes Meta actually sends', () => {
  assert.deepEqual(parseInboundMessages(webhook('STOP')), [{ from: FROM, text: 'STOP' }])

  // A quick-reply button sends its label as the message body.
  const button = {
    entry: [{ changes: [{ value: { messages: [
      { from: FROM, type: 'button', button: { text: 'Stop promotions' } },
    ] } }] }],
  }
  assert.deepEqual(parseInboundMessages(button), [{ from: FROM, text: 'Stop promotions' }])

  // A delivery-status payload carries no inbound messages and must not look
  // like one.
  const statuses = {
    entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.x', status: 'delivered' }] } }] }],
  }
  assert.deepEqual(parseInboundMessages(statuses), [])
})

test('stop words are matched on the whole message, not inside it', () => {
  for (const yes of ['STOP', 'stop', ' Stop. ', 'unsubscribe', 'Stop promotions', 'OPT OUT']) {
    assert.equal(isStopRequest(yes), true, `"${yes}" should be a stop request`)
  }

  /*
   * The dangerous direction. A substring test would read the first of these as
   * an opt-out and silently unsubscribe somebody who asked for the opposite.
   */
  for (const no of [
    "please don't stop sending me offers",
    'do you have a stop near the salon',
    'non stop service was great',
    'hi',
    '',
  ]) {
    assert.equal(isStopRequest(no), false, `"${no}" should NOT be a stop request`)
  }
})

test('replying STOP opts the customer out', async () => {
  const result = await applyInboundWebhook(webhook('STOP'))
  assert.equal(result.optedOut, 1, 'the stop request did not take effect')

  const [row] = await db.select().from(customer).where(eq(customer.id, C1))
  assert.ok(row?.marketingOptOutAt, 'no opt-out was recorded')
  assert.equal(row?.marketingOptInAt, null, 'the prior opt-in survived the stop request')
})

test('it stops only the salon that actually messaged them', async () => {
  /*
   * The same phone number can be a customer of two salons. One salon's customer
   * asking to be left alone is not consent to unsubscribe them from a business
   * they never heard from, so the opt-out follows the message being replied to.
   */
  const [other] = await db.select().from(customer).where(eq(customer.id, C2))
  assert.equal(
    other?.marketingOptOutAt, null,
    'a stop reply to one salon unsubscribed the customer from another',
  )
  assert.ok(other?.marketingOptInAt, 'the other salon\'s opt-in was cleared too')
})

test('a reply to a particular message stops the salon that sent it, not whoever wrote last', async () => {
  /*
   * Salon Two's bill arrived AFTER Salon One's offer. The customer swiped to
   * reply STOP to the offer. Going by "the most recent message" named Salon
   * Two; the reply context names Salon One.
   */
  await resetShared()
  const payload = {
    entry: [{ changes: [{ value: { messages: [{
      from: SHARED_FROM, type: 'button',
      button: { text: 'Stop promotions' },
      context: { from: '15550000000', id: 'wamid.salon-one' },
    }] } }] }],
  }
  assert.equal(parseInboundMessages(payload)[0]?.contextId, 'wamid.salon-one')

  const result = await applyInboundWebhook(payload)
  assert.equal(result.optedOut, 1)
  assert.equal(await optedOut(C3), true, 'the salon that was replied to kept sending')
  assert.equal(await optedOut(C4), false, 'a salon that was not replied to was stopped')
})

test('a typed STOP with no reply context stops every salon that messaged them through us', async () => {
  // They see one "Vylaura" sender and cannot address a salon behind it.
  await resetShared()
  const result = await applyInboundWebhook(webhook('STOP', SHARED_FROM))
  assert.equal(result.optedOut, 2)
  assert.equal(await optedOut(C3), true)
  assert.equal(await optedOut(C4), true)
})

test('an ordinary reply changes nothing', async () => {
  // Reset, then send something conversational.
  await db.update(customer)
    .set({ marketingOptOutAt: null, marketingOptInAt: new Date(), marketingOptInSource: 'counter' })
    .where(eq(customer.id, C1))

  const result = await applyInboundWebhook(webhook('thanks, see you next month'))
  assert.equal(result.optedOut, 0)

  const [row] = await db.select().from(customer).where(eq(customer.id, C1))
  assert.equal(row?.marketingOptOutAt, null, 'a friendly reply unsubscribed the customer')
})

test('a stop from a number nobody has messaged is ignored quietly', async () => {
  const result = await applyInboundWebhook(webhook('STOP', '919999900009'))
  assert.equal(result.optedOut, 0)
  assert.equal(result.received, 1, 'the message was not even parsed')
})

test('a malformed payload does not throw', async () => {
  // Meta changes payload shapes. This runs after a 200 has already been sent,
  // so throwing here would only produce noise in the logs.
  for (const junk of [null, undefined, {}, { entry: null }, { entry: [{}] }]) {
    const result = await applyInboundWebhook(junk)
    assert.equal(result.optedOut, 0)
  }
})
