import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DrizzleQueryError } from 'drizzle-orm/errors'
import { errorSerializer, logger, requestSerializer, responseSerializer } from './logger.js'

/**
 * What reaches a log line. These pin the privacy policy's claims about logs:
 * no query-string values, no headers beyond the user agent, and no values from
 * a failed query.
 */

const PHONE = '9876543210'

test('a request is logged by path, with query parameter names but never their values', () => {
  const out = requestSerializer({
    id: 7,
    method: 'GET',
    originalUrl: `/api/v1/customers/lookup?phone=${PHONE}&page=2&phone=1112223334`,
    headers: {
      'user-agent': 'Mozilla/5.0 (Test)',
      'x-hub-signature-256': 'sha256=secret',
      'x-forwarded-for': '203.0.113.9',
      authorization: 'Bearer abc',
      cookie: 'sb-auth=abc',
    },
    ip: '203.0.113.9',
  })

  assert.deepEqual(out, {
    id: 7,
    method: 'GET',
    path: '/api/v1/customers/lookup',
    queryKeys: ['phone', 'page'],
    ip: '203.0.113.9',
    userAgent: 'Mozilla/5.0 (Test)',
  })
  const text = JSON.stringify(out)
  assert.ok(!text.includes(PHONE), 'a phone number from the query string reached the log')
  assert.ok(!text.includes('secret'), 'a webhook signature reached the log')
  assert.ok(!text.includes('Bearer'), 'an authorization header reached the log')
})

test("Meta's webhook handshake does not put the verify token in the log", () => {
  const out = requestSerializer({
    method: 'GET',
    originalUrl: '/api/v1/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=s3cr3t&hub.challenge=42',
  })
  assert.equal(out.path, '/api/v1/webhooks/whatsapp')
  assert.ok(!JSON.stringify(out).includes('s3cr3t'))
})

test('a request with no query string carries no queryKeys at all', () => {
  const out = requestSerializer({ method: 'POST', url: '/api/v1/billing/invoices' })
  assert.equal(out.path, '/api/v1/billing/invoices')
  assert.equal('queryKeys' in out, false)
})

test('a response is logged by status alone', () => {
  assert.deepEqual(responseSerializer({ statusCode: 201 }), { statusCode: 201 })
})

test('a failed query is logged with its SQL but without the values it was writing', () => {
  const pgError = Object.assign(new Error('duplicate key value violates unique constraint "customer_franchise_phone_uq"'), {
    code: '23505',
    constraint: 'customer_franchise_phone_uq',
    table: 'customer',
    detail: `Key (franchise_id, phone)=(f1, ${PHONE}) already exists.`,
  })
  const err = new DrizzleQueryError(
    'insert into "customer" ("name", "phone") values ($1, $2)',
    ['Priya Sharma', PHONE],
    pgError,
  )

  const out = errorSerializer(err) as Record<string, unknown>
  const text = JSON.stringify(out)

  assert.ok(!text.includes(PHONE), 'a phone number from a failed query reached the log')
  assert.ok(!text.includes('Priya'), 'a customer name from a failed query reached the log')
  assert.equal(out.message, 'Failed query: insert into "customer" ("name", "phone") values ($1, $2)')
  assert.equal('params' in out, false)

  const cause = out.cause as Record<string, unknown>
  assert.equal(cause.code, '23505', 'the Postgres error code is what diagnoses the failure')
  assert.equal(cause.constraint, 'customer_franchise_phone_uq')
  assert.equal('detail' in cause, false)
})

test('an ordinary error passes through with its message and stack', () => {
  const out = errorSerializer(new TypeError('boom')) as Record<string, unknown>
  assert.equal(out.type, 'TypeError')
  assert.equal(out.message, 'boom')
  assert.match(String(out.stack), /TypeError: boom/)
})

test('the application logger uses the safe error serializer', () => {
  const serializers = (logger as unknown as Record<symbol, Record<string, (v: unknown) => unknown>>)[
    Symbol.for('pino.serializers')
  ]!
  const out = serializers.err!(new DrizzleQueryError('select 1', [PHONE])) as Record<string, unknown>
  assert.ok(!JSON.stringify(out).includes(PHONE))
})

/**
 * WIRED, NOT MERELY WRITTEN. The serializers above are only worth anything if
 * the real app's request logger uses them, so this finds pino-http in the real
 * middleware stack and runs ITS serializers.
 */
test('the real app logs requests through these serializers', async () => {
  const { createApp } = await import('../app.js')
  const app = createApp()

  type Layer = { handle?: { logger?: Record<symbol, Record<string, (v: unknown) => unknown>> } }
  const stack = (app as unknown as { router: { stack: Layer[] } }).router.stack
  const httpLogger = stack.map((l) => l.handle?.logger).find(Boolean)
  assert.ok(httpLogger, 'pino-http is not mounted in app.ts')

  const serializers = httpLogger[Symbol.for('pino.serializers')]!
  const req = serializers.req!({
    method: 'GET',
    originalUrl: `/api/v1/customers/lookup?phone=${PHONE}`,
    headers: { 'x-hub-signature-256': 'sha256=secret', 'user-agent': 'UA' },
  }) as Record<string, unknown>
  assert.equal(req.path, '/api/v1/customers/lookup')
  assert.ok(!JSON.stringify(req).includes(PHONE))
  assert.ok(!JSON.stringify(req).includes('secret'))

  const err = serializers.err!(new DrizzleQueryError('select 1', [PHONE]))
  assert.ok(!JSON.stringify(err).includes(PHONE))
})
