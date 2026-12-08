import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { eq, sql } from 'drizzle-orm'
import type { Ctx } from '../../lib/context.js'

/**
 * WHO A CAMPAIGN ACTUALLY REACHES, AND HOW MANY.
 *
 * Three failures this pins, each of which looked right on the screen:
 *
 * 1. "Membership just expired" previewed and passed the cap on the few lapsed
 *    members, then the worker messaged EVERY opted-in customer, because the
 *    stored audience dropped `recentlyLapsed`.
 * 2. Two campaigns started back to back both saw the whole monthly allowance,
 *    because only messages already sent were counted.
 * 3. The worker never re-checked the cap, and re-resolving the audience could
 *    send to more people than the owner approved.
 *
 * WhatsApp is made to look configured with dummy credentials and Meta itself
 * is replaced by a stub, so nothing leaves this machine. Both are set BEFORE
 * the application modules load, because env.ts reads the environment once.
 */
process.env.WHATSAPP_PHONE_NUMBER_ID = 'test-phone-number-id'
process.env.WHATSAPP_ACCESS_TOKEN = 'test-access-token'

const sentTo: string[] = []
const realFetch = globalThis.fetch
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  if (String(url).startsWith('https://graph.facebook.com/')) {
    const body = JSON.parse(String(init?.body)) as { to: string }
    sentTo.push(body.to)
    return new Response(JSON.stringify({ messages: [{ id: `wamid.${sentTo.length}` }] }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    })
  }
  return realFetch(url, init)
}) as typeof fetch

const { closeDb, db } = await import('../../db/client.js')
const {
  appUser, branch, customer, franchise, membership, membershipPlan,
  whatsappCampaign, whatsappMessage,
} = await import('../../db/schema/index.js')
const whatsapp = await import('./whatsapp.service.js')
const repo = await import('./whatsapp.repo.js')

const F = '00000000-0000-4000-b000-0000000cb001'
const B = '00000000-0000-4000-b000-0000000cb011'
const U = '00000000-0000-4000-b000-0000000cb021'
const PLAN = '00000000-0000-4000-b000-0000000cb031'
const LAPSED = '00000000-0000-4000-b000-0000000cb041'
const OTHERS = [
  '00000000-0000-4000-b000-0000000cb042',
  '00000000-0000-4000-b000-0000000cb043',
  '00000000-0000-4000-b000-0000000cb044',
  '00000000-0000-4000-b000-0000000cb045',
]

const ctx: Ctx = {
  userId: U, franchiseId: F, branchId: null, role: 'super_owner',
  email: 'owner@campaign.test', staffId: null,
}

async function cleanup() {
  await db.delete(whatsappMessage).where(eq(whatsappMessage.branchId, B))
  await db.delete(whatsappCampaign).where(eq(whatsappCampaign.franchiseId, F))
  await db.delete(membership).where(eq(membership.branchId, B))
  await db.delete(membershipPlan).where(eq(membershipPlan.franchiseId, F))
  await db.delete(customer).where(eq(customer.franchiseId, F))
  await db.delete(appUser).where(eq(appUser.id, U))
  await db.delete(branch).where(eq(branch.id, B))
  await db.delete(franchise).where(eq(franchise.id, F))
}

async function setCap(cap: number) {
  await db.update(branch)
    .set({ settings: sql`jsonb_set(${branch.settings}, '{whatsappMonthlyMarketingCap}', ${String(cap)}::jsonb)` })
    .where(eq(branch.id, B))
}

before(async () => {
  await cleanup()
  await db.insert(franchise).values({ id: F, name: 'Campaign Test' })
  await db.insert(branch).values({
    id: B, franchiseId: F, name: 'CT One', code: 'CMP01', address: 'x', phone: '9000000041',
  })
  await db.insert(appUser).values({
    id: U, franchiseId: F, branchId: B, email: ctx.email, name: 'CT Owner', role: 'super_owner',
  })

  // Five customers, all opted in. Only one holds a plan that lapsed this week.
  const optedIn = { marketingOptInAt: new Date('2026-08-01T09:00:00Z'), marketingOptInSource: 'counter' }
  await db.insert(customer).values([LAPSED, ...OTHERS].map((id, i) => ({
    id, franchiseId: F, name: `Campaign Person ${i}`, phone: `91234500${10 + i}`, gender: 'female' as const,
    ...optedIn,
  })))
  await db.insert(membershipPlan).values({ id: PLAN, franchiseId: F, tier: 'gold', name: 'CT Gold', price: '999.00' })
  await db.insert(membership).values({
    customerId: LAPSED, planId: PLAN, branchId: B, status: 'expired',
    startDate: sql`current_date - 62` as unknown as string,
    endDate: sql`current_date - 2` as unknown as string,
  })
})

beforeEach(async () => {
  sentTo.length = 0
  await db.delete(whatsappMessage).where(eq(whatsappMessage.branchId, B))
  await db.delete(whatsappCampaign).where(eq(whatsappCampaign.franchiseId, F))
  await db.update(membership).set({ renewalReminderSentAt: null }).where(eq(membership.customerId, LAPSED))
  await setCap(300)
})

after(async () => {
  globalThis.fetch = realFetch
  await cleanup()
  await closeDb()
})

test('a "membership just expired" campaign reaches only the lapsed member', async () => {
  const preview = await whatsapp.campaignPreview(ctx, { branchId: B, recentlyLapsed: true })
  assert.equal(preview.audienceSize, 1, 'the preview should see the one lapsed member')

  const started = await whatsapp.startCampaign(ctx, {
    branchId: B, message: 'Renew this week', recentlyLapsed: true,
  })
  const [stored] = await db.select().from(whatsappCampaign).where(eq(whatsappCampaign.id, started.campaignId))
  assert.equal(stored?.audience.recentlyLapsed, true, 'the stored audience dropped the lapsed filter')

  await whatsapp.runCampaign(started.campaignId)
  assert.equal(sentTo.length, 1, `sent to ${sentTo.length} customers instead of the one lapsed member`)
  assert.equal(sentTo[0], '91' + '9123450010')
})

test('a second campaign cannot spend the allowance the first was promised', async () => {
  await setCap(3)
  await whatsapp.startCampaign(ctx, { branchId: B, message: 'One', customerIds: OTHERS.slice(0, 2) })

  // Nothing has been sent yet: only the reservation stands between these two.
  const preview = await whatsapp.campaignPreview(ctx, { branchId: B, customerIds: OTHERS.slice(2, 4) })
  assert.equal(preview.queuedThisMonth, 2)
  assert.equal(preview.remainingThisMonth, 1)

  await assert.rejects(
    () => whatsapp.startCampaign(ctx, { branchId: B, message: 'Two', customerIds: OTHERS.slice(2, 4) }),
    (err: Error & { code?: string }) => err.code === 'RATE_LIMITED',
  )
})

test('the worker refuses a campaign that no longer fits under the cap', async () => {
  const started = await whatsapp.startCampaign(ctx, { branchId: B, message: 'Hi', customerIds: OTHERS.slice(0, 2) })
  // The cap is lowered after the campaign was accepted.
  await setCap(1)

  const outcome = await whatsapp.runCampaign(started.campaignId)
  assert.equal(outcome.ran, false)
  assert.equal(sentTo.length, 0, 'messages went out past the monthly cap')

  const [row] = await db.select().from(whatsappCampaign).where(eq(whatsappCampaign.id, started.campaignId))
  assert.equal(row?.status, 'failed')
  assert.match(String(row?.error), /Not sent/)
})

test('the worker never sends to more people than the owner approved', async () => {
  // Approved for one, while three match the filter by the time it runs.
  const campaign = await repo.createCampaign({
    franchiseId: F, branchId: B, createdBy: U, message: 'Hi', templateName: 'salon_promotion',
    audience: { customerIds: OTHERS.slice(0, 3) },
    total: 1, estimatedCost: '0.86', idempotencyKey: null,
  })
  await whatsapp.runCampaign(campaign.id)
  assert.equal(sentTo.length, 1)
})
