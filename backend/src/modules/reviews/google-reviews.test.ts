import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import type { AddressInfo } from 'node:net'
import { eq, inArray, sql } from 'drizzle-orm'
import type { Ctx } from '../../lib/context.js'

/**
 * GOOGLE REVIEWS, AGAINST A STUBBED GOOGLE.
 *
 * What these pin:
 *
 * 1. A REVOKED CONNECTION IS NOTICED. Google answers a revoked, expired or
 *    password-changed grant with `invalid_grant`, which is permanent. It used to
 *    be reported as a temporary failure, so the branch was retried every hour
 *    forever and Settings never asked the owner to reconnect.
 * 2. A branch already flagged as broken is not polled again until it is fixed.
 * 3. Approving a reply on a revoked connection says so, and flags the branch.
 * 4. The salon's switch for automatic replies to 4-5 star reviews is obeyed,
 *    and is ON when the salon has never touched it.
 * 5. An owner can pick their location from what Google says they manage,
 *    instead of typing an id Google never shows them.
 *
 * Google (OAuth and the reviews API) and the Claude API are replaced by a
 * stub, and the credentials they need are set before the application loads,
 * because env.ts reads the environment once.
 */
process.env.GOOGLE_BUSINESS_CLIENT_ID = 'test-client-id'
process.env.GOOGLE_BUSINESS_CLIENT_SECRET = 'test-client-secret'
process.env.TOKEN_ENCRYPTION_KEY = 'ab'.repeat(32)
process.env.ANTHROPIC_API_KEY = 'test-anthropic-key'

const REVOKED_TOKEN = 'refresh-token-the-salon-revoked'
const GOOD_TOKEN = 'refresh-token-still-valid'

const calls = { tokenRefresh: [] as string[], reviews: [] as string[], replies: [] as string[] }
const realFetch = globalThis.fetch
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  // The Claude SDK may hand over a Request rather than a string.
  const href = url instanceof Request ? url.url : String(url)
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json' },
  })

  if (href === 'https://oauth2.googleapis.com/token') {
    const refresh = new URLSearchParams(String(init?.body)).get('refresh_token') ?? ''
    calls.tokenRefresh.push(refresh)
    return refresh === REVOKED_TOKEN
      ? json(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' })
      : json(200, { access_token: `access-for-${refresh}`, expires_in: 3600 })
  }
  if (href === 'https://api.anthropic.com/v1/messages') {
    return json(200, {
      id: 'msg_stub', type: 'message', role: 'assistant', model: 'claude-haiku-4-5',
      content: [{ type: 'text', text: 'Thank you so much for the kind words!' }],
      stop_reason: 'end_turn', stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 10 },
    })
  }
  if (href.startsWith('https://mybusinessaccountmanagement.googleapis.com/v1/accounts')) {
    return json(200, { accounts: [{ name: 'accounts/1' }] })
  }
  if (href.startsWith('https://mybusinessbusinessinformation.googleapis.com/v1/accounts/1/locations')) {
    return json(200, {
      locations: [{
        name: 'locations/12', title: 'GR Good Salon',
        storefrontAddress: { addressLines: ['1 MG Road'], locality: 'Hyderabad' },
      }],
    })
  }
  if (href.startsWith('https://mybusiness.googleapis.com/v4/') && href.endsWith('/reply')) {
    calls.replies.push(href)
    return json(200, {})
  }
  if (href.startsWith('https://mybusiness.googleapis.com/v4/')) {
    calls.reviews.push(href)
    return json(200, {
      reviews: [{
        reviewId: 'stub-review-1', reviewer: { displayName: 'Stub Reviewer' },
        starRating: 'FIVE', comment: 'Lovely', createTime: '2026-09-20T10:00:00Z',
      }],
    })
  }
  if (href.startsWith('http://127.0.0.1:')) return realFetch(url, init)
  // Nothing in this file may reach a real service. Fail loudly, not slowly.
  throw new Error(`unexpected fetch in test: ${href}`)
}) as typeof fetch

const { closeDb, db } = await import('../../db/client.js')
const { appUser, branch, franchise, review } = await import('../../db/schema/index.js')
const { encryptSecret } = await import('../../lib/crypto.js')
const reviews = await import('./reviews.service.js')
const { REVOKED_MESSAGE } = await import('./google.client.js')
const { branchRoutes } = await import('../branch/branch.routes.js')
const { errorHandler } = await import('../../middleware/error-handler.js')
const { auditLog, notification } = await import('../../db/schema/index.js')

const F = '00000000-0000-4000-b000-0000000cd001'
const B_REVOKED = '00000000-0000-4000-b000-0000000cd011'
const B_GOOD = '00000000-0000-4000-b000-0000000cd012'
const U = '00000000-0000-4000-b000-0000000cd021'
const PENDING = '00000000-0000-4000-b000-0000000cd031'
const POSITIVE_ON = '00000000-0000-4000-b000-0000000cd032'
const POSITIVE_OFF = '00000000-0000-4000-b000-0000000cd033'

const ctx: Ctx = {
  userId: U, franchiseId: F, branchId: null, role: 'super_owner',
  email: 'owner@google-reviews.test', staffId: null,
}

let baseUrl = ''
let server: ReturnType<express.Express['listen']> | null = null

async function cleanup() {
  await db.delete(auditLog).where(eq(auditLog.franchiseId, F))
  await db.delete(review).where(inArray(review.branchId, [B_REVOKED, B_GOOD]))
  // A held reply notifies the owners, and the notification references them.
  await db.delete(notification).where(eq(notification.userId, U))
  await db.delete(appUser).where(eq(appUser.id, U))
  await db.delete(branch).where(inArray(branch.id, [B_REVOKED, B_GOOD]))
  await db.delete(franchise).where(eq(franchise.id, F))
}

before(async () => {
  await cleanup()
  await db.insert(franchise).values({ id: F, name: 'Google Review Salon' })
  await db.insert(branch).values([
    {
      id: B_REVOKED, franchiseId: F, name: 'GR Revoked', code: 'GRR01', address: 'x', phone: '9000000061',
      googleLocationId: 'accounts/1/locations/11', googleRefreshToken: encryptSecret(REVOKED_TOKEN),
    },
    {
      id: B_GOOD, franchiseId: F, name: 'GR Good', code: 'GRG01', address: 'y', phone: '9000000062',
      googleLocationId: 'accounts/1/locations/12', googleRefreshToken: encryptSecret(GOOD_TOKEN),
    },
  ])
  await db.insert(appUser).values({
    id: U, franchiseId: F, branchId: B_GOOD, email: ctx.email, name: 'GR Owner', role: 'super_owner',
  })
})

after(async () => {
  globalThis.fetch = realFetch
  await new Promise((resolve) => (server ? server.close(resolve) : resolve(null)))
  try {
    await cleanup()
  } finally {
    // An open pool keeps the process alive, so a failed cleanup must not skip it.
    await closeDb()
  }
})

async function connectionError(branchId: string) {
  const [row] = await db.select({ e: branch.googleConnectionError }).from(branch).where(eq(branch.id, branchId))
  return row?.e ?? null
}

test('a revoked Google connection is flagged so the owner is asked to reconnect', async () => {
  await reviews.pollAllBranches()

  assert.equal(await connectionError(B_REVOKED), REVOKED_MESSAGE, 'the revoked branch was not flagged')
  assert.equal(await connectionError(B_GOOD), null, 'a healthy branch was flagged')

  const [stored] = await db.select().from(review).where(eq(review.branchId, B_GOOD))
  assert.equal(stored?.externalId, 'stub-review-1', 'the healthy branch was not read')
})

test('a branch flagged as broken is not polled again until it is fixed', async () => {
  calls.tokenRefresh.length = 0
  await reviews.pollAllBranches()
  assert.ok(
    !calls.tokenRefresh.includes(REVOKED_TOKEN),
    'the revoked connection was retried although it can never succeed',
  )
})

test('approving a reply on a revoked connection says so, and flags the branch', async () => {
  // As if the owner had reconnected and Google then revoked the new grant too.
  await db.update(branch).set({ googleConnectionError: null }).where(eq(branch.id, B_REVOKED))
  await db.insert(review).values({
    id: PENDING, branchId: B_REVOKED, externalId: 'stub-review-pending', authorName: 'Unhappy',
    rating: 2, text: 'Slow', sentiment: 'negative', aiReply: 'We are sorry.', replyStatus: 'awaiting_approval',
  })

  await assert.rejects(
    () => reviews.approveReply(ctx, PENDING),
    (err: Error & { code?: string }) => err.code === 'BUSINESS_RULE' && /Reconnect/.test(err.message),
  )
  assert.equal(await connectionError(B_REVOKED), REVOKED_MESSAGE)

  const [row] = await db.select().from(review).where(eq(review.id, PENDING))
  assert.equal(row?.replyStatus, 'awaiting_approval', 'a reply that never reached Google was marked sent')
  assert.equal(calls.replies.length, 0)
})

async function freshFiveStar(id: string, externalId: string) {
  await db.insert(review).values({
    id, branchId: B_GOOD, externalId, authorName: 'Happy', rating: 5,
    text: 'Wonderful', sentiment: 'positive', replyStatus: 'none',
  })
}

async function replyStatus(id: string) {
  const [row] = await db.select({ s: review.replyStatus }).from(review).where(eq(review.id, id))
  return row?.s
}

test('a 5-star reply is posted automatically when the salon has never touched the switch', async () => {
  const before = calls.replies.length
  await freshFiveStar(POSITIVE_ON, 'stub-review-auto-on')
  await reviews.generateReply(POSITIVE_ON)
  assert.equal(await replyStatus(POSITIVE_ON), 'sent')
  assert.equal(calls.replies.length, before + 1)
})

test('with automatic replies switched off, a 5-star reply waits for the owner', async () => {
  await db.update(branch)
    .set({ settings: sql`${branch.settings} || '{"reviewAutoReply": false}'::jsonb` })
    .where(eq(branch.id, B_GOOD))

  const before = calls.replies.length
  await freshFiveStar(POSITIVE_OFF, 'stub-review-auto-off')
  await reviews.generateReply(POSITIVE_OFF)
  assert.equal(await replyStatus(POSITIVE_OFF), 'awaiting_approval', 'posted although the salon switched it off')
  assert.equal(calls.replies.length, before, 'a reply reached Google')
})

// ------------------------------------------------- choosing the location

async function startApp() {
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.ctx = ctx
    next()
  })
  app.use('/branches', branchRoutes)
  app.use(errorHandler)
  server = app.listen(0)
  await new Promise((resolve) => server!.once('listening', resolve))
  baseUrl = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`
}

test('an owner chooses their location from what Google says they manage', async () => {
  await startApp()
  const res = await fetch(`${baseUrl}/branches/${B_GOOD}/google/locations`)
  assert.equal(res.status, 200)
  const body = await res.json() as { data: { id: string; title: string; address: string | null }[] }
  assert.deepEqual(body.data, [{
    id: 'accounts/1/locations/12', title: 'GR Good Salon', address: '1 MG Road, Hyderabad',
  }])
})

test('a location id that is not Google\'s own format is refused', async () => {
  const res = await fetch(`${baseUrl}/branches/${B_GOOD}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ googleLocationId: 'My Salon, MG Road' }),
  })
  assert.equal(res.status, 400)
})

test('choosing a new location clears a stale connection error so polling resumes', async () => {
  await db.update(branch).set({ googleConnectionError: 'HTTP 404' }).where(eq(branch.id, B_GOOD))
  const res = await fetch(`${baseUrl}/branches/${B_GOOD}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ googleLocationId: 'accounts/1/locations/99' }),
  })
  assert.equal(res.status, 200)
  assert.equal(await connectionError(B_GOOD), null)
})

test('the automatic-reply switch is saved without disturbing other settings', async () => {
  await db.update(branch)
    .set({ settings: sql`'{"monthlyRevenueGoal": 123456}'::jsonb` })
    .where(eq(branch.id, B_GOOD))
  const res = await fetch(`${baseUrl}/branches/${B_GOOD}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ settings: { reviewAutoReply: false } }),
  })
  assert.equal(res.status, 200)
  const [row] = await db.select({ settings: branch.settings }).from(branch).where(eq(branch.id, B_GOOD))
  assert.equal(row?.settings.reviewAutoReply, false)
  assert.equal(row?.settings.monthlyRevenueGoal, 123456)
})

test('nothing here touched another franchise', async () => {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(review)
    .where(eq(review.externalId, 'stub-review-1'))
  assert.equal(row?.n, 1)
})
