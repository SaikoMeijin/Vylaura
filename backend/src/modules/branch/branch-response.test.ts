import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import type { AddressInfo } from 'node:net'
import { eq } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import { appUser, auditLog, branch, franchise } from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import { errorHandler } from '../../middleware/error-handler.js'
import { branchRoutes } from './branch.routes.js'

/**
 * WHAT A BRANCH RESPONSE CARRIES TO THE BROWSER.
 *
 * The branch routes returned whole rows, so the salon's encrypted Google
 * refresh token went to every Owner's browser with each branch. It is stored
 * encrypted; it still has no business leaving the server.
 *
 * The real router is mounted behind a stub that supplies the tenant context
 * `authenticate` would have built, because the real one verifies a Supabase
 * token the test cannot mint.
 */

const F = '00000000-0000-4000-b000-0000000ce001'
const B = '00000000-0000-4000-b000-0000000ce011'
const U = '00000000-0000-4000-b000-0000000ce021'
const STORED_TOKEN = 'v1:not-a-real-ciphertext-but-must-never-leave'

const ctx: Ctx = {
  userId: U, franchiseId: F, branchId: null, role: 'super_owner',
  email: 'owner@branch-response.test', staffId: null,
}

let baseUrl = ''
let server: ReturnType<express.Express['listen']> | null = null

async function cleanup() {
  await db.delete(auditLog).where(eq(auditLog.franchiseId, F))
  await db.delete(appUser).where(eq(appUser.id, U))
  await db.delete(branch).where(eq(branch.franchiseId, F))
  await db.delete(franchise).where(eq(franchise.id, F))
}

before(async () => {
  await cleanup()
  await db.insert(franchise).values({ id: F, name: 'Branch Response Salon' })
  await db.insert(branch).values({
    id: B, franchiseId: F, name: 'BR One', code: 'BRS01', address: 'x', phone: '9000000071',
    googleRefreshToken: STORED_TOKEN, googleAccountEmail: 'salon@example.test',
  })
  await db.insert(appUser).values({
    id: U, franchiseId: F, branchId: B, email: ctx.email, name: 'BR Owner', role: 'super_owner',
  })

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
})

after(async () => {
  await new Promise((resolve) => server?.close(resolve))
  await cleanup()
  await closeDb()
})

function assertNoToken(text: string, where: string) {
  assert.ok(!text.includes(STORED_TOKEN), `${where} sent the Google token to the browser`)
  assert.ok(!text.includes('googleRefreshToken'), `${where} still names the token field`)
}

test('listing branches does not send the Google token', async () => {
  const res = await fetch(`${baseUrl}/branches`)
  assert.equal(res.status, 200)
  const text = await res.text()
  assertNoToken(text, 'GET /branches')
  const body = JSON.parse(text) as { data: { id: string; isArchived: boolean }[] }
  assert.equal(body.data.find((b) => b.id === B)?.isArchived, false)
})

test('editing a branch does not send the Google token back', async () => {
  const res = await fetch(`${baseUrl}/branches/${B}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'BR One Renamed' }),
  })
  assert.equal(res.status, 200)
  assertNoToken(await res.text(), 'PATCH /branches/:id')
})

test('the connection status says whether it is connected without the token', async () => {
  const res = await fetch(`${baseUrl}/branches/${B}/google`)
  assert.equal(res.status, 200)
  const text = await res.text()
  assertNoToken(text, 'GET /branches/:id/google')
  assert.equal((JSON.parse(text) as { data: { connected: boolean } }).data.connected, true)
})
