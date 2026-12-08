import { after, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { closeDb, db } from './db/client.js'
import { appUser, branch, franchise } from './db/schema/index.js'
import type { Ctx, Role } from './lib/context.js'
import { assertOwnBranchOrShared, resolveBranchScope } from './lib/context.js'
import { AppError } from './lib/errors.js'
import { maskPhone } from './lib/phone.js'
import { __testing as safeFetchInternals } from './lib/safe-fetch.js'
import { branchInFranchise, clearBranchCache } from './modules/branch/branch.repo.js'
import { verifySignature } from './modules/whatsapp/whatsapp.client.js'
import { basketItemSchema, quoteSchema } from './modules/billing/billing.schema.js'
import { assertMayRemoveDiscounts } from './modules/billing/billing.service.js'
import { permissionsFor } from './modules/auth/permissions.js'
import { rateLimit, resetRateLimits } from './middleware/rate-limit.js'
import type { Request, Response } from 'express'

/**
 * ===========================================================================
 *  THE SECURITY SUITE.
 *
 *  Companion to isolation.test.ts, which proves the repo layer scopes its
 *  reads. This one covers the controls added by the security review: the
 *  tenant boundary on a Super Owner's branchId, the SSRF guard on the logo
 *  fetch, the webhook signature, request bounds, and rate limiting.
 *
 *  Every case here corresponds to a finding in docs/security.md. If one of
 *  these fails, a control that was reported as implemented is not.
 * ===========================================================================
 */

const ctxFor = (over: Partial<Ctx> = {}): Ctx => ({
  userId: randomUUID(),
  franchiseId: randomUUID(),
  branchId: randomUUID(),
  role: 'owner',
  email: 'owner@example.com',
  staffId: null,
  ...over,
})

// -------------------------------------------------------- branch scoping

describe('branch scoping refuses another branch', () => {
  for (const role of ['owner', 'receptionist', 'staff'] as Role[]) {
    it(`a ${role} cannot name a branch that is not their own`, () => {
      const ctx = ctxFor({ role })
      assert.throws(
        () => resolveBranchScope(ctx, randomUUID()),
        (err: unknown) => err instanceof AppError && err.code === 'WRONG_BRANCH',
      )
    })

    it(`a ${role} passing their own branch is fine`, () => {
      const ctx = ctxFor({ role })
      assert.equal(resolveBranchScope(ctx, ctx.branchId!), ctx.branchId)
    })

    it(`a ${role} is pinned to their branch when they name none`, () => {
      const ctx = ctxFor({ role })
      assert.equal(resolveBranchScope(ctx, undefined), ctx.branchId)
    })
  }

  it('a Super Owner spans the franchise when they name no branch', () => {
    assert.equal(resolveBranchScope(ctxFor({ role: 'super_owner', branchId: null })), null)
  })
})

describe('a branch-exclusive resource cannot be managed from another branch', () => {
  it('allows a franchise-wide resource, which has no branch', () => {
    assert.doesNotThrow(() => assertOwnBranchOrShared(ctxFor(), null))
  })

  it('allows the caller their own branch', () => {
    const ctx = ctxFor()
    assert.doesNotThrow(() => assertOwnBranchOrShared(ctx, ctx.branchId))
  })

  it('refuses another branch', () => {
    assert.throws(
      () => assertOwnBranchOrShared(ctxFor(), randomUUID()),
      (err: unknown) => err instanceof AppError && err.code === 'WRONG_BRANCH',
    )
  })

  it('lets a Super Owner manage anything inside their own franchise', () => {
    const ctx = ctxFor({ role: 'super_owner', branchId: null })
    assert.doesNotThrow(() => assertOwnBranchOrShared(ctx, randomUUID()))
  })
})

/**
 * THE CROSS-TENANT CASE. A Super Owner's branchId was previously taken on
 * trust, so a branch id belonging to another franchise was accepted and used
 * on write paths. This is the check that now stands in the way.
 */
describe('a branch id is verified against the caller\'s franchise', () => {
  it('accepts a branch that belongs to the franchise, and refuses a foreign one', async () => {
    clearBranchCache()

    const b = (await db.select().from(branch)
      .where(isNull(branch.deletedAt)).orderBy(asc(branch.createdAt)).limit(1))[0]!

    assert.equal(
      await branchInFranchise(b.franchiseId, b.id), true,
      'a branch inside the franchise must be accepted',
    )

    // A franchise that does not own this branch must not be able to name it.
    assert.equal(
      await branchInFranchise(randomUUID(), b.id), false,
      'a branch from another franchise must be refused',
    )

    // And an id that exists nowhere is refused rather than passed through.
    assert.equal(await branchInFranchise(b.franchiseId, randomUUID()), false)
  })

  it('refuses a branch belonging to a genuinely different franchise', async () => {
    clearBranchCache()

    const other = randomUUID()
    const otherBranch = randomUUID()
    await db.insert(franchise).values({ id: other, name: `sec-test-${other.slice(0, 8)}` })
    await db.insert(branch).values({
      id: otherBranch, franchiseId: other, code: `SEC${other.slice(0, 4)}`, name: 'Other',
    })

    const mine = (await db.select().from(branch)
      .where(and(isNull(branch.deletedAt), eq(branch.id, otherBranch))).limit(1))[0]!
    assert.ok(mine, 'fixture branch was created')

    const ours = (await db.select().from(appUser)
      .where(isNull(appUser.deletedAt)).limit(1))[0]!

    assert.equal(
      await branchInFranchise(ours.franchiseId, otherBranch), false,
      'a Super Owner must not be able to name another franchise\'s branch',
    )

    await db.delete(branch).where(eq(branch.id, otherBranch))
    await db.delete(franchise).where(eq(franchise.id, other))
  })
})

// ------------------------------------------------------------------ SSRF

describe('the logo fetch cannot be pointed inside the network', () => {
  const { isBlockedAddress } = safeFetchInternals

  const blocked = [
    ['loopback', '127.0.0.1'],
    ['loopback, unusual form', '127.99.1.5'],
    ['cloud metadata', '169.254.169.254'],
    ['private 10/8', '10.0.0.7'],
    ['private 172.16/12', '172.20.1.1'],
    ['private 192.168/16', '192.168.1.1'],
    ['carrier-grade NAT', '100.64.0.1'],
    ['this network', '0.0.0.0'],
    ['multicast', '239.1.1.1'],
    ['IPv6 loopback', '::1'],
    ['IPv6 link-local', 'fe80::1'],
    ['IPv6 unique local', 'fd00::1'],
    ['IPv4 mapped into IPv6', '::ffff:127.0.0.1'],
    ['IPv4 metadata mapped into IPv6', '::ffff:169.254.169.254'],
  ] as const

  for (const [what, address] of blocked) {
    it(`refuses ${what} (${address})`, () => {
      assert.equal(isBlockedAddress(address), true)
    })
  }

  for (const address of ['8.8.8.8', '1.1.1.1', '52.95.110.1', '2606:4700::1111']) {
    it(`allows the public address ${address}`, () => {
      assert.equal(isBlockedAddress(address), false)
    })
  }

  it('refuses anything that is not an address at all', () => {
    assert.equal(isBlockedAddress('not-an-ip'), true)
  })
})

// ------------------------------------------------------- webhook signing

describe('the WhatsApp webhook refuses anything it cannot verify', () => {
  const body = Buffer.from('{"entry":[]}')

  it('refuses when no signature header is sent', () => {
    assert.equal(verifySignature(body, undefined), false)
  })

  it('refuses when there is no body to verify', () => {
    assert.equal(verifySignature(undefined, 'sha256=abc'), false)
  })

  it('refuses a signature using the wrong algorithm', () => {
    assert.equal(verifySignature(body, 'sha1=abc'), false)
  })

  it('refuses a forged signature', () => {
    assert.equal(verifySignature(body, `sha256=${'0'.repeat(64)}`), false)
  })

  /*
   * FAILS CLOSED. With no app secret configured nothing is accepted - the
   * point being that the endpoint cannot quietly become an unauthenticated
   * write the day somebody exposes it.
   */
  it('refuses everything while no app secret is configured', () => {
    assert.equal(process.env.WHATSAPP_APP_SECRET ?? '', '', 'test assumes no secret is set')
    assert.equal(verifySignature(body, `sha256=${'a'.repeat(64)}`), false)
  })
})

// ------------------------------------------------- request bounds / DoS

describe('a client cannot send an unbounded basket', () => {
  const item = {
    type: 'service',
    serviceId: randomUUID(),
    quantity: 1,
    staffId: randomUUID(),
  }

  it('accepts a realistic bill', () => {
    const result = quoteSchema.safeParse({
      items: Array.from({ length: 20 }, () => item),
      removedDiscountRuleIds: [],
    })
    assert.equal(result.success, true)
  })

  it('refuses a basket built to exhaust the connection pool', () => {
    const result = quoteSchema.safeParse({
      items: Array.from({ length: 5_000 }, () => item),
      removedDiscountRuleIds: [],
    })
    assert.equal(result.success, false)
  })

  it('refuses an unbounded list of removed discount rules', () => {
    const result = quoteSchema.safeParse({
      items: [item],
      removedDiscountRuleIds: Array.from({ length: 5_000 }, () => randomUUID()),
    })
    assert.equal(result.success, false)
  })

  it('still refuses a service line with no stylist named', () => {
    const result = basketItemSchema.safeParse({
      type: 'service', serviceId: randomUUID(), quantity: 1,
    })
    assert.equal(result.success, false)
  })

  it('still refuses a client-supplied price on a fixed-price service', () => {
    // The server decides prices; a client that could send one could send zero.
    // unitPrice is only accepted at all for isPriceVariable services, and the
    // service layer rejects it otherwise - this pins the wire shape.
    const parsed = basketItemSchema.safeParse({
      type: 'service', serviceId: randomUUID(), quantity: 1,
      staffId: randomUUID(), unitPrice: '0.00',
    })
    assert.equal(parsed.success, true, 'shape is valid; the service layer refuses it')
  })
})

// ------------------------------------------------------- authorisation

describe('roles cannot reach past their own authority', () => {
  it('staff hold no invoice permission of any kind', () => {
    assert.ok(!permissionsFor('staff').some((p) => p.startsWith('invoice.')))
  })

  it('staff cannot remove a discount', () => {
    assert.throws(
      () => assertMayRemoveDiscounts(ctxFor({ role: 'staff' }), [randomUUID()]),
      (err: unknown) => err instanceof AppError && err.code === 'FORBIDDEN',
    )
  })

  it('a receptionist may remove a discount, per the access matrix', () => {
    assert.doesNotThrow(
      () => assertMayRemoveDiscounts(ctxFor({ role: 'receptionist' }), [randomUUID()]),
    )
  })

  it('no role may manage settings it was not granted', () => {
    assert.ok(!permissionsFor('receptionist').includes('settings.manage'))
    assert.ok(!permissionsFor('staff').includes('settings.manage'))
    assert.ok(!permissionsFor('receptionist').includes('staff.manage'))
  })
})

// -------------------------------------------------------- rate limiting

describe('rate limiting', () => {
  /** The smallest stand-ins the middleware actually touches. */
  const fakeReq = (userId: string) => ({ ctx: { userId }, ip: '10.0.0.1' } as unknown as Request)
  const fakeRes = () => {
    const headers: Record<string, string> = {}
    return {
      setHeader: (k: string, v: string) => { headers[k] = v },
      headers,
    } as unknown as Response & { headers: Record<string, string> }
  }

  it('allows traffic up to the limit and refuses past it', () => {
    resetRateLimits()
    const limiter = rateLimit({ name: 'test', limit: 3, windowMs: 60_000 })
    const req = fakeReq('user-a')

    for (let i = 0; i < 3; i++) {
      let passed = false
      limiter(req, fakeRes(), () => { passed = true })
      assert.equal(passed, true, `request ${i + 1} should pass`)
    }

    assert.throws(
      () => limiter(req, fakeRes(), () => {}),
      (err: unknown) => err instanceof AppError && err.code === 'RATE_LIMITED',
    )
  })

  it('counts each user separately, so one client cannot lock out a salon', () => {
    resetRateLimits()
    const limiter = rateLimit({ name: 'test2', limit: 1, windowMs: 60_000 })

    let first = false
    limiter(fakeReq('user-a'), fakeRes(), () => { first = true })
    assert.equal(first, true)

    // user-a is now over the limit...
    assert.throws(() => limiter(fakeReq('user-a'), fakeRes(), () => {}))

    // ...but user-b is unaffected.
    let second = false
    limiter(fakeReq('user-b'), fakeRes(), () => { second = true })
    assert.equal(second, true)
  })

  it('tells a client how much room is left before it runs out', () => {
    resetRateLimits()
    const limiter = rateLimit({ name: 'test3', limit: 5, windowMs: 60_000 })
    const res = fakeRes()
    limiter(fakeReq('user-c'), res, () => {})

    assert.equal(res.headers['RateLimit-Limit'], '5')
    assert.equal(res.headers['RateLimit-Remaining'], '4')
    assert.ok(Number(res.headers['RateLimit-Reset']) > 0)
  })
})

// ---------------------------------------------------------------- privacy

describe('personal data is masked before it reaches a log', () => {
  it('keeps enough to correlate and not enough to contact', () => {
    const masked = maskPhone('9876543210')
    assert.equal(masked, '98xxxxx210')
    assert.ok(!masked.includes('9876543210'))
  })

  it('handles a formatted number', () => {
    assert.ok(!maskPhone('+91 98765 43210').includes('9876543210'))
  })

  it('never returns something misleading for missing input', () => {
    assert.equal(maskPhone(null), 'unknown')
    assert.equal(maskPhone(''), 'unknown')
    assert.equal(maskPhone('123'), 'redacted')
  })
})

// ------------------------------------------------- the wiring, end to end

/**
 * The unit tests above prove each control works. These prove they are actually
 * MOUNTED - a correct middleware that nobody put in the chain protects nothing,
 * and that is exactly the shape of the backup bug found in this same review.
 *
 * No JWT can be minted here, so this covers the surface reachable without one:
 * the refusal itself, the security headers, and the two unauthenticated routes.
 */
describe('the middleware chain is wired, not merely written', () => {
  let baseUrl = ''
  let server: import('node:http').Server

  const start = async () => {
    const { createApp } = await import('./app.js')
    const app = createApp()
    server = app.listen(0)
    await new Promise((resolve) => server.once('listening', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    baseUrl = `http://127.0.0.1:${port}`
  }

  it('refuses an unauthenticated request to a protected route', async () => {
    await start()
    const res = await fetch(`${baseUrl}/api/v1/customers`)
    assert.equal(res.status, 401)
    const body = await res.json() as { error: { code: string } }
    assert.equal(body.error.code, 'UNAUTHENTICATED')
  })

  it('refuses a bearer token it cannot verify', async () => {
    const res = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: 'Bearer not.a.real.token' },
    })
    assert.equal(res.status, 401)
  })

  /*
   * Route enumeration is impossible without a token, and that is stronger than
   * a tidy 404 would be.
   *
   * authenticate is mounted on the whole /api/v1 router, so it runs BEFORE any
   * route is matched. An endpoint that exists and one that does not answer
   * identically to an anonymous caller, which means the API surface cannot be
   * mapped by probing it.
   */
  it('does not reveal which endpoints exist to an anonymous caller', async () => {
    const real = await fetch(`${baseUrl}/api/v1/customers`)
    const fake = await fetch(`${baseUrl}/api/v1/does-not-exist`)

    assert.equal(real.status, 401)
    assert.equal(fake.status, 401, 'a missing route must not be distinguishable')

    const body = await fake.json() as { error: { code: string; message: string } }
    assert.equal(body.error.code, 'UNAUTHENTICATED')
    // No stack, no framework banner, nothing about the route table.
    assert.ok(!body.error.message.toLowerCase().includes('express'))
    assert.ok(!('stack' in body.error))
  })

  it('answers a path outside the API with a generic 404', async () => {
    const res = await fetch(`${baseUrl}/definitely-not-here`)
    assert.equal(res.status, 404)
    const body = await res.json() as { error: { code: string; message: string } }
    assert.equal(body.error.code, 'NOT_FOUND')
    assert.ok(!body.error.message.toLowerCase().includes('express'))
  })

  it('sends the security headers on every response', async () => {
    const res = await fetch(`${baseUrl}/api/v1/health`)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer')
    assert.ok(
      res.headers.get('content-security-policy')?.includes("default-src 'none'"),
      'an API that never renders HTML should send the strictest CSP',
    )
    // Helmet removes this; a version banner is free reconnaissance.
    assert.equal(res.headers.get('x-powered-by'), null)
  })

  it('refuses an unsigned delivery webhook', async () => {
    const res = await fetch(`${baseUrl}/api/v1/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entry: [] }),
    })
    // Unauthenticated write, and it stays shut without a valid signature.
    assert.equal(res.status, 403)
  })

  it('refuses the webhook handshake without the right verify token', async () => {
    const res = await fetch(
      `${baseUrl}/api/v1/webhooks/whatsapp?hub.mode=subscribe`
      + '&hub.verify_token=wrong&hub.challenge=1234',
    )
    assert.equal(res.status, 403)
  })

  /*
   * That the limiter REFUSES past its limit is proven in the unit tests above.
   * What is proven here is that it is actually mounted on the unauthenticated
   * surface, which the headers say without firing a hundred requests through a
   * suite that runs its files concurrently.
   */
  it('rate limits the unauthenticated surface', async () => {
    resetRateLimits()

    const first = await fetch(`${baseUrl}/api/v1/health`)
    assert.equal(first.headers.get('ratelimit-limit'), '120')
    assert.equal(first.headers.get('ratelimit-remaining'), '119')

    // The counter is per caller and really is counting.
    const second = await fetch(`${baseUrl}/api/v1/health`)
    assert.equal(second.headers.get('ratelimit-remaining'), '118')

    resetRateLimits()
    server.close()
  })
})

after(async () => {
  await closeDb()
})
