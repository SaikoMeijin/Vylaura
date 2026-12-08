import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import type { Request } from 'express'
import { logger } from '../lib/logger.js'
import {
  __testing, recordSignal, resetSecurityMonitor, type SecuritySignal,
} from './security-monitor.js'

/**
 * DETECTION HAS TO BE QUIET UNTIL IT IS NOT.
 *
 * Two failure modes matter here and they pull in opposite directions.
 *
 * Alerting too eagerly is the one that actually kills monitoring: a channel
 * that cries wolf on ordinary traffic gets muted within a week, and then the
 * real signal arrives into a muted channel. Alerting once and then going quiet
 * for the rest of the window is what makes the line readable.
 *
 * The other is alerting with the data it is meant to be protecting. A
 * detection log that copies customer records or tokens is a second breach.
 */

type Captured = { obj: Record<string, unknown>; msg: string }

/** Swaps pino's warn for a recorder, and hands back the captured lines. */
function captureWarnings(run: () => void): Captured[] {
  const captured: Captured[] = []
  const original = logger.warn.bind(logger)

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ;(logger as any).warn = (obj: unknown, msg?: string) => {
    captured.push({ obj: obj as Record<string, unknown>, msg: msg ?? '' })
  }
  try {
    run()
  } finally {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(logger as any).warn = original
  }
  return captured
}

function fakeRequest(over: Partial<Request> = {}): Request {
  return {
    ip: '203.0.113.9',
    path: '/api/v1/customers',
    method: 'GET',
    ...over,
  } as Request
}

/** An authenticated caller, so the alert keys on the account rather than an IP. */
function authedRequest(): Request {
  return fakeRequest({
    ctx: {
      userId: 'user-1', franchiseId: 'franchise-1', branchId: 'branch-1',
      role: 'receptionist', email: 'rec@example.test', staffId: null,
    },
  } as Partial<Request>)
}

beforeEach(() => {
  resetSecurityMonitor()
})

test('it stays silent below the threshold', () => {
  const { limit } = __testing.THRESHOLDS.auth_failure

  const lines = captureWarnings(() => {
    const req = fakeRequest()
    for (let i = 0; i < limit - 1; i += 1) recordSignal(req, 'auth_failure')
  })

  assert.equal(lines.length, 0, 'it alerted on traffic that had not crossed the line')
})

test('it alerts once the threshold is crossed', () => {
  const { limit } = __testing.THRESHOLDS.auth_failure

  const lines = captureWarnings(() => {
    const req = fakeRequest()
    for (let i = 0; i < limit; i += 1) recordSignal(req, 'auth_failure')
  })

  assert.equal(lines.length, 1)
  assert.equal(lines[0]?.msg, 'SECURITY: auth_failure')
  assert.equal(lines[0]?.obj.security, 'auth_failure')
  assert.equal(lines[0]?.obj.count, limit)
})

test('it alerts ONCE per window, not once per request', () => {
  /*
   * The property that decides whether anybody still reads this channel in a
   * month. A script running flat out must produce one line, not ten thousand.
   */
  const { limit } = __testing.THRESHOLDS.auth_failure

  const lines = captureWarnings(() => {
    const req = fakeRequest()
    for (let i = 0; i < limit * 20; i += 1) recordSignal(req, 'auth_failure')
  })

  assert.equal(lines.length, 1, `alerted ${lines.length} times for one burst`)
})

test('two sources are counted separately', () => {
  // Otherwise a busy salon and an attacker share a counter, and either the
  // salon triggers the alert or the attacker hides behind it.
  const { limit } = __testing.THRESHOLDS.auth_failure

  const lines = captureWarnings(() => {
    for (let i = 0; i < limit - 1; i += 1) {
      recordSignal(fakeRequest({ ip: '203.0.113.1' }), 'auth_failure')
      recordSignal(fakeRequest({ ip: '203.0.113.2' }), 'auth_failure')
    }
  })

  assert.equal(lines.length, 0, 'two sources below the line were counted as one')
})

test('signals do not bleed into each other', () => {
  const lines = captureWarnings(() => {
    const req = fakeRequest()
    // Enough of each to alert on neither, but enough combined to alert if the
    // counters were shared.
    for (let i = 0; i < 4; i += 1) recordSignal(req, 'forbidden')
    for (let i = 0; i < 9; i += 1) recordSignal(req, 'auth_failure')
  })

  assert.equal(lines.length, 0)
})

test('an authenticated caller is identified by account, not by IP', () => {
  const { limit } = __testing.THRESHOLDS.forbidden

  const lines = captureWarnings(() => {
    const req = authedRequest()
    for (let i = 0; i < limit; i += 1) recordSignal(req, 'forbidden')
  })

  const line = lines[0]?.obj
  assert.ok(line)
  // The account is what gets suspended, so it is what the alert has to name.
  assert.equal(line.user, 'user-1')
  assert.equal(line.franchiseId, 'franchise-1')
  assert.equal(line.role, 'receptionist')
  assert.ok(!('ip' in line), 'an authenticated alert fell back to the IP')
})

test('an alert carries no tokens, headers or customer data', () => {
  /*
   * A detection log that copies what it is protecting is a second breach. The
   * alert exists to say "look here", not to be the evidence itself.
   */
  const { limit } = __testing.THRESHOLDS.bulk_export

  const lines = captureWarnings(() => {
    const req = fakeRequest({
      headers: { authorization: 'Bearer super-secret-token', cookie: 'sb=abc' },
      body: { name: 'Asha Kumar', phone: '9876543210' },
    } as Partial<Request>)
    for (let i = 0; i < limit; i += 1) recordSignal(req, 'bulk_export')
  })

  const serialised = JSON.stringify(lines[0]?.obj)
  assert.ok(!serialised.includes('super-secret-token'), 'a token reached the alert')
  assert.ok(!serialised.includes('sb=abc'), 'a cookie reached the alert')
  assert.ok(!serialised.includes('Asha Kumar'), 'a customer name reached the alert')
  assert.ok(!serialised.includes('9876543210'), 'a phone number reached the alert')
  assert.ok(!serialised.includes('headers'), 'headers reached the alert')
})

test('every signal has a threshold, so none can be silently unmonitored', () => {
  const signals: SecuritySignal[] = [
    'auth_failure', 'forbidden', 'rate_limited', 'bulk_export',
  ]
  for (const signal of signals) {
    const t = __testing.THRESHOLDS[signal]
    assert.ok(t, `${signal} has no threshold`)
    assert.ok(t.limit > 0, `${signal} would alert on nothing`)
    assert.ok(t.windowMs > 0, `${signal} has no window`)
  }
})

test('a broken request object does not throw', () => {
  /*
   * This runs in the response path of a payments system. Detection failing
   * silently is bad; detection taking down billing is worse.
   */
  assert.doesNotThrow(() => {
    recordSignal(undefined as unknown as Request, 'auth_failure')
    recordSignal(null as unknown as Request, 'forbidden')
  })
})

/**
 * WIRED, NOT MERELY WRITTEN.
 *
 * The tests above prove the counter works. None of them prove it is mounted,
 * and a middleware that is written but never `app.use`d is the exact failure
 * this codebase has already shipped once: `jobs/backup.ts` was complete,
 * correct, and never registered with the queue, so it had never run.
 *
 * This drives real HTTP through the real app and asserts the alert appears.
 */
test('unauthenticated requests to the real app trigger the alert', async () => {
  const { createApp } = await import('../app.js')
  const { resetRateLimits } = await import('./rate-limit.js')

  resetRateLimits()
  resetSecurityMonitor()

  const app = createApp()
  const server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  const baseUrl = `http://127.0.0.1:${port}`

  const captured: Captured[] = []
  const original = logger.warn.bind(logger)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ;(logger as any).warn = (obj: unknown, msg?: string) => {
    captured.push({ obj: obj as Record<string, unknown>, msg: msg ?? '' })
  }

  try {
    const { limit } = __testing.THRESHOLDS.auth_failure
    for (let i = 0; i < limit; i += 1) {
      const res = await fetch(`${baseUrl}/api/v1/customers`)
      // Every one of these is a 401 the monitor has to see, which is why it is
      // mounted above `authenticate` rather than inside the router.
      assert.equal(res.status, 401)
    }
  } finally {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ;(logger as any).warn = original
    await new Promise((resolve) => server.close(resolve))
  }

  const alerts = captured.filter((c) => c.msg === 'SECURITY: auth_failure')
  assert.equal(
    alerts.length, 1,
    'the security monitor is not mounted in app.ts, or fired more than once',
  )
  assert.equal(alerts[0]?.obj.security, 'auth_failure')
})
