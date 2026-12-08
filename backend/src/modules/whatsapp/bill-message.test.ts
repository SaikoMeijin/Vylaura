import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { eq, sql } from 'drizzle-orm'

/**
 * A BILL MESSAGE GOES OUT WHETHER OR NOT THE BRANCH HAS A REVIEW LINK.
 *
 * There used to be one bill template with the review link as its fifth
 * variable. A branch that had not entered a link sent "" there, Meta refuses an
 * empty variable, and every bill from that branch failed - the customer got no
 * receipt at all. Now a branch without a link uses `bill_receipt`, the same
 * receipt without the review line.
 *
 * WhatsApp is made to look configured and Meta is stubbed, before the
 * application modules load (env.ts reads the environment once).
 */
process.env.WHATSAPP_PHONE_NUMBER_ID = 'test-phone-number-id'
process.env.WHATSAPP_ACCESS_TOKEN = 'test-access-token'

type SentTemplate = { name: string; components?: { parameters: { text: string }[] }[] }
const sent: SentTemplate[] = []
const realFetch = globalThis.fetch
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  if (String(url).startsWith('https://graph.facebook.com/')) {
    sent.push((JSON.parse(String(init?.body)) as { template: SentTemplate }).template)
    return new Response(JSON.stringify({ messages: [{ id: `wamid.bill.${sent.length}` }] }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    })
  }
  return realFetch(url, init)
}) as typeof fetch

const { closeDb, db } = await import('../../db/client.js')
const { appUser, branch, customer, franchise, invoice, whatsappMessage } = await import('../../db/schema/index.js')
const { sendBillMessage, TEMPLATES } = await import('./whatsapp.service.js')

const F = '00000000-0000-4000-b000-0000000cc001'
const B = '00000000-0000-4000-b000-0000000cc011'
const U = '00000000-0000-4000-b000-0000000cc021'
const C = '00000000-0000-4000-b000-0000000cc031'
const INV = '00000000-0000-4000-b000-0000000cc041'

async function cleanup() {
  await db.delete(whatsappMessage).where(eq(whatsappMessage.branchId, B))
  await db.delete(invoice).where(eq(invoice.id, INV))
  await db.delete(customer).where(eq(customer.id, C))
  await db.delete(appUser).where(eq(appUser.id, U))
  await db.delete(branch).where(eq(branch.id, B))
  await db.delete(franchise).where(eq(franchise.id, F))
}

before(async () => {
  await cleanup()
  await db.insert(franchise).values({ id: F, name: 'Bill Message Salon' })
  await db.insert(branch).values({
    id: B, franchiseId: F, name: 'BM One', code: 'BMS01', address: 'x', phone: '9000000051',
  })
  await db.insert(appUser).values({
    id: U, franchiseId: F, branchId: B, email: 'owner@bill-message.test', name: 'BM Owner', role: 'owner',
  })
  await db.insert(customer).values({
    id: C, franchiseId: F, name: 'Receipt Customer', phone: '9123460001', gender: 'female',
  })
  await db.insert(invoice).values({
    id: INV, franchiseId: F, branchId: B, customerId: C,
    invoiceNumber: 'BMS01-000001', createdBy: U,
    subtotal: '500.00', discountAmount: '0', totalAmount: '500.00',
    paymentMethod: 'cash', status: 'completed',
  })
})

beforeEach(async () => {
  sent.length = 0
  await db.delete(whatsappMessage).where(eq(whatsappMessage.branchId, B))
})

after(async () => {
  globalThis.fetch = realFetch
  await cleanup()
  await closeDb()
})

test('a branch with no review link still sends the bill, without the link', async () => {
  for (const missing of [null, '   ']) {
    sent.length = 0
    await db.delete(whatsappMessage).where(eq(whatsappMessage.branchId, B))
    await db.update(branch).set({ googleReviewUrl: missing }).where(eq(branch.id, B))

    const result = await sendBillMessage(INV)
    assert.equal(result.sent, true, `the bill was not sent when the link was ${JSON.stringify(missing)}`)

    const template = sent[0]!
    assert.equal(template.name, TEMPLATES.BILL)
    const values = template.components![0]!.parameters.map((p) => p.text)
    assert.deepEqual(values, ['Receipt Customer', 'Bill Message Salon', 'BMS01-000001', '500.00'])
    assert.ok(values.every((v) => v.trim() !== ''), 'an empty variable was sent to Meta')
  }

  const [logged] = await db.select().from(whatsappMessage).where(eq(whatsappMessage.branchId, B))
  assert.equal(logged?.templateName, TEMPLATES.BILL, 'the message log names the wrong template')
})

test('a branch with a review link sends the review template with the link last', async () => {
  const link = 'https://g.page/r/example/review'
  await db.update(branch).set({ googleReviewUrl: link }).where(eq(branch.id, B))

  const result = await sendBillMessage(INV)
  assert.equal(result.sent, true)
  assert.equal(sent[0]?.name, TEMPLATES.BILL_WITH_REVIEW)
  const values = sent[0]!.components![0]!.parameters.map((p) => p.text)
  assert.equal(values.length, 5)
  assert.equal(values[4], link)
})

test('the two bill templates are distinct, and both are utility messages', async () => {
  assert.notEqual(TEMPLATES.BILL, TEMPLATES.BILL_WITH_REVIEW)
  await db.update(branch).set({ googleReviewUrl: null }).where(eq(branch.id, B))
  await sendBillMessage(INV)
  const [row] = await db.select({ t: whatsappMessage.messageType }).from(whatsappMessage)
    .where(sql`${whatsappMessage.branchId} = ${B}`)
  assert.equal(row?.t, 'utility')
})
