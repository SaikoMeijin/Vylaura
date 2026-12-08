import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import type { AddressInfo } from 'node:net'
import { and, eq, sql } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import { appUser, auditLog, branch, customer, franchise } from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import { errorHandler } from '../../middleware/error-handler.js'
import { customerRoutes } from './customer.routes.js'

/**
 * A NEW CUSTOMER, THROUGH THE REAL ROUTE.
 *
 * Two properties the privacy policy states and nothing else checks:
 *
 * 1. Adding a customer records NO marketing consent. They are 'unknown' - in no
 *    campaign - until somebody asks them. Giving a number at the counter is not
 *    an opt-in under Meta's policy, the Terms, or docs/api-contracts.md.
 * 2. Creating and correcting a customer is audited, and the audit entry names
 *    WHICH fields changed but never their values, so the trail does not become
 *    a second copy of the personal data.
 *
 * The real customer router is mounted behind a stub that supplies the tenant
 * context `authenticate` would have built, because the real one verifies a
 * Supabase token the test cannot mint.
 */

const F = '00000000-0000-4000-b000-0000000ca001'
const B = '00000000-0000-4000-b000-0000000ca011'
const U = '00000000-0000-4000-b000-0000000ca021'

const ctx: Ctx = {
  userId: U, franchiseId: F, branchId: B, role: 'owner',
  email: 'owner@customer-audit.test', staffId: null,
}

const NAME = 'Audit Testcustomer'
const PHONE = '9123400001'

let baseUrl = ''
let server: ReturnType<express.Express['listen']> | null = null

async function cleanup() {
  await db.delete(auditLog).where(eq(auditLog.franchiseId, F))
  await db.delete(customer).where(eq(customer.franchiseId, F))
  await db.delete(appUser).where(eq(appUser.id, U))
  await db.delete(branch).where(eq(branch.id, B))
  await db.delete(franchise).where(eq(franchise.id, F))
}

before(async () => {
  await cleanup()
  await db.insert(franchise).values({ id: F, name: 'Customer Audit Test' })
  await db.insert(branch).values({
    id: B, franchiseId: F, name: 'CA One', code: 'CAU01', address: 'x', phone: '9000000031',
  })
  await db.insert(appUser).values({
    id: U, franchiseId: F, branchId: B, email: ctx.email, name: 'CA Owner', role: 'owner',
  })

  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.ctx = ctx
    next()
  })
  app.use('/customers', customerRoutes)
  app.use(errorHandler)
  server = app.listen(0)
  await new Promise((resolve) => server!.once('listening', resolve))
  baseUrl = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`
})

after(async () => {
  await new Promise((resolve) => server?.close(resolve))
  await cleanup()
  await closeDb()
})

/** The audit write is deliberately not awaited by the route, so wait for it. */
async function auditEntry(action: string, entityId: string) {
  for (let i = 0; i < 50; i += 1) {
    const [row] = await db.select().from(auditLog).where(and(
      eq(auditLog.franchiseId, F),
      eq(auditLog.action, action),
      eq(auditLog.entityId, entityId),
    ))
    if (row) return row
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  return null
}

let customerId = ''

test('a customer added at the counter has not been asked about offers', async () => {
  const res = await fetch(`${baseUrl}/customers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: NAME, phone: PHONE, gender: 'female' }),
  })
  assert.equal(res.status, 201)
  const body = await res.json() as { data: { id: string; marketingStatus: string } }
  customerId = body.data.id

  assert.equal(body.data.marketingStatus, 'unknown', 'a new customer was opted in to marketing')

  const [row] = await db.select().from(customer).where(eq(customer.id, customerId))
  assert.equal(row?.marketingOptInAt, null)
  assert.equal(row?.marketingOptInSource, null)
})

test('creating a customer is audited, without their name or number', async () => {
  const entry = await auditEntry('customer.created', customerId)
  assert.ok(entry, 'no audit entry for a new customer')
  assert.equal(entry.actorId, U)
  const text = JSON.stringify(entry)
  assert.ok(!text.includes(PHONE) && !text.includes('Testcustomer'), 'personal data in the audit entry')
})

test('a correction is audited by field name, never by value', async () => {
  const res = await fetch(`${baseUrl}/customers/${customerId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Audit Renamed', phone: '9123400002' }),
  })
  assert.equal(res.status, 200)

  const entry = await auditEntry('customer.corrected', customerId)
  assert.ok(entry, 'no audit entry for a correction')
  assert.deepEqual(
    (entry.details as { fields: string[] }).fields.slice().sort(),
    ['name', 'phone'],
  )
  const text = JSON.stringify(entry)
  assert.ok(!text.includes('Renamed') && !text.includes('9123400002'), 'the new values reached the audit entry')
})

test('nothing leaked into another franchise', async () => {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(auditLog)
    .where(and(eq(auditLog.entityId, customerId), sql`${auditLog.franchiseId} <> ${F}`))
  assert.equal(row?.n, 0)
})
