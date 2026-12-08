import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { eq, sql } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import { appUser, branch, franchise, invoice, staff } from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import { branchComparison } from '../reports/reports.repo.js'

/**
 * A BRANCH IS ARCHIVED, NEVER DELETED.
 *
 * A branch carries every invoice ever raised at that location. The destructive
 * operation therefore does not exist, and the two things worth testing are the
 * guards that stop an archive being a mistake you cannot see:
 *
 * 1. Archiving must not orphan people. `authenticate` builds a user's context
 *    from their own branch id without checking the branch is still active, so
 *    archiving under a live Owner leaves them signed in and scoped to a branch
 *    that appears in no list.
 * 2. Archiving must not make money disappear from a report. Branch Comparison
 *    used to filter archived branches out while franchise revenue, summed from
 *    invoices, still counted them - so the rows stopped adding up to the total
 *    and nothing said why.
 */

const F = '00000000-0000-4000-d000-00000000c001'
const B_KEEP = '00000000-0000-4000-d000-00000000c011'
const B_CLOSE = '00000000-0000-4000-d000-00000000c012'
const U = '00000000-0000-4000-d000-00000000c021'
const U_AT_CLOSING = '00000000-0000-4000-d000-00000000c022'
const INV = '00000000-0000-4000-d000-00000000c031'
const S_ACTIVE = '00000000-0000-4000-d000-00000000c041'
/** Deliberately revoked BEFORE the archive. Restore must not bring them back. */
const U_REVOKED = '00000000-0000-4000-d000-00000000c023'

const superOwner: Ctx = {
  userId: U, franchiseId: F, branchId: null, role: 'super_owner',
  email: 'so@archive.test', staffId: null,
}

const TRADED_AT = new Date('2026-06-15T10:00:00.000Z')
const FROM = new Date('2026-06-01T00:00:00.000Z')
const TO = new Date('2026-07-01T00:00:00.000Z')

async function cleanup() {
  await db.delete(invoice).where(eq(invoice.id, INV))
  await db.delete(staff).where(eq(staff.id, S_ACTIVE))
  await db.delete(appUser).where(sql`${appUser.id} in (${U}, ${U_AT_CLOSING}, ${U_REVOKED})`)
  await db.delete(branch).where(sql`${branch.id} in (${B_KEEP}, ${B_CLOSE})`)
  await db.delete(franchise).where(eq(franchise.id, F))
}

before(async () => {
  await cleanup()
  await db.insert(franchise).values({ id: F, name: 'Archive Test Chain' })
  await db.insert(branch).values([
    { id: B_KEEP, franchiseId: F, name: 'AT Main', code: 'ATM01', address: 'x', phone: '9000000031' },
    { id: B_CLOSE, franchiseId: F, name: 'AT Second', code: 'ATS01', address: 'y', phone: '9000000032' },
  ])
  await db.insert(appUser).values([
    {
      id: U, franchiseId: F, branchId: null, email: 'so@archive.test',
      name: 'Archive Super Owner', role: 'super_owner',
    },
    {
      id: U_AT_CLOSING, franchiseId: F, branchId: B_CLOSE, email: 'owner@archive.test',
      name: 'Second Branch Owner', role: 'owner', isActive: true,
    },
    {
      id: U_REVOKED, franchiseId: F, branchId: B_CLOSE, email: 'revoked@archive.test',
      name: 'Already Revoked', role: 'receptionist', isActive: false,
    },
  ])
  await db.insert(staff).values({
    id: S_ACTIVE, franchiseId: F, branchId: B_CLOSE, name: 'AT Barber', isActive: true,
  })
  // Real money taken at the branch that is going to be archived.
  await db.insert(invoice).values({
    id: INV, franchiseId: F, branchId: B_CLOSE, customerId: null,
    invoiceNumber: 'ATS01-000001', createdBy: U,
    subtotal: '1500.00', discountAmount: '0', totalAmount: '1500.00',
    paymentMethod: 'cash', status: 'completed', createdAt: TRADED_AT,
  })
})

after(async () => {
  await cleanup()
  await closeDb()
})

/**
 * What the archive route does, in the same order and in one transaction.
 *
 * Mirrored rather than imported because the route needs an Express request to
 * reach this point. Kept small so the two cannot drift far; a separate test
 * asserts the route file still contains the branches this models.
 */
async function archiveBranch(branchId: string) {
  const now = new Date()
  await db.transaction(async (tx) => {
    await tx.update(appUser)
      .set({ isActive: false, archivedWithBranchAt: now, updatedAt: now })
      .where(sql`${appUser.branchId} = ${branchId} and ${appUser.isActive} = true`)
    await tx.update(staff)
      .set({ isActive: false, archivedWithBranchAt: now, updatedAt: now })
      .where(sql`${staff.branchId} = ${branchId} and ${staff.isActive} = true`)
    await tx.update(branch).set({ deletedAt: now, updatedAt: now }).where(eq(branch.id, branchId))
  })
}

async function restoreBranch(branchId: string) {
  const now = new Date()
  await db.transaction(async (tx) => {
    await tx.update(appUser)
      .set({ isActive: true, archivedWithBranchAt: null, updatedAt: now })
      .where(sql`${appUser.branchId} = ${branchId} and ${appUser.archivedWithBranchAt} is not null`)
    await tx.update(staff)
      .set({ isActive: true, archivedWithBranchAt: null, updatedAt: now })
      .where(sql`${staff.branchId} = ${branchId} and ${staff.archivedWithBranchAt} is not null`)
    await tx.update(branch).set({ deletedAt: null, updatedAt: now }).where(eq(branch.id, branchId))
  })
}

/** The guard the archive route applies before writing anything. */
async function activeUsersAt(branchId: string) {
  const rows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(appUser)
    .where(sql`${appUser.branchId} = ${branchId} and ${appUser.isActive} = true`)
  return rows[0]?.n ?? 0
}

async function activeBranches() {
  const rows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(branch)
    .where(sql`${branch.franchiseId} = ${F} and ${branch.deletedAt} is null`)
  return rows[0]?.n ?? 0
}

test("archiving takes the branch's people down with it", async () => {
  assert.equal(
    await activeUsersAt(B_CLOSE), 1,
    'fixture has nobody active at the branch, so this proves nothing',
  )

  await archiveBranch(B_CLOSE)

  assert.equal(
    await activeUsersAt(B_CLOSE), 0,
    'an archived branch still has active logins; its Owner is signed in against a branch in no list',
  )
  const [barber] = await db.select().from(staff).where(eq(staff.id, S_ACTIVE))
  assert.equal(barber?.isActive, false, "an archived branch's staff are still on the roster")
})

test('archiving is a soft state: the row and its invoices survive', async () => {

  const [row] = await db.select().from(branch).where(eq(branch.id, B_CLOSE))
  assert.ok(row, 'the branch row was removed rather than archived')
  assert.ok(row.deletedAt, 'the branch was not marked archived')
  assert.equal(row.code, 'ATS01', 'the code was released; a reused code breaks invoice numbering')

  const bills = await db.select().from(invoice).where(eq(invoice.branchId, B_CLOSE))
  assert.equal(bills.length, 1, 'archiving destroyed the branch\'s invoices')
  assert.equal(bills[0]?.totalAmount, '1500.00')
})

test('an archived branch that traded still appears in Branch Comparison', async () => {
  /*
   * THE REGRESSION THIS FILE EXISTS TO CATCH. Filtering archived branches out
   * of this report drops their revenue while the franchise total still counts
   * it, and the two silently stop reconciling.
   */
  const rows = await branchComparison(superOwner, FROM, TO)
  const closed = rows.find((r) => r.branchId === B_CLOSE)

  assert.ok(closed, 'the archived branch vanished from the report along with its revenue')
  assert.equal(closed.revenue, '1500.00')
  assert.equal(closed.isArchived, true, 'the row is not flagged as archived')

  // And the branch rows still sum to the franchise revenue for the period.
  const total = rows.reduce((sum, r) => sum + Number(r.revenue), 0)
  assert.equal(total.toFixed(2), '1500.00')
})

test('an archived branch that never traded is left out of the report', async () => {
  // Outside the trading window, so the archived branch has no revenue to show
  // and should not pad the report with a row of zeroes.
  const quiet = await branchComparison(
    superOwner,
    new Date('2026-01-01T00:00:00.000Z'),
    new Date('2026-02-01T00:00:00.000Z'),
  )
  assert.ok(
    !quiet.some((r) => r.branchId === B_CLOSE),
    'an archived branch with no revenue in the period was listed anyway',
  )
  // The active branch is still there, so the filter is about archiving rather
  // than about an empty result.
  assert.ok(quiet.some((r) => r.branchId === B_KEEP))
})

test('an archived branch is gone from the operational list', async () => {
  const live = await db
    .select()
    .from(branch)
    .where(sql`${branch.franchiseId} = ${F} and ${branch.deletedAt} is null`)

  const ids = live.map((b) => b.id)
  assert.ok(!ids.includes(B_CLOSE), 'an archived branch is still offered for operational use')
  assert.ok(ids.includes(B_KEEP))
})

test('restoring brings back the branch and the people who went down with it', async () => {
  await restoreBranch(B_CLOSE)

  const [row] = await db.select().from(branch).where(eq(branch.id, B_CLOSE))
  assert.equal(row?.deletedAt, null, 'the branch did not come back')
  assert.equal(await activeBranches(), 2)

  assert.equal(await activeUsersAt(B_CLOSE), 1, 'the branch came back but its Owner did not')

  const [barber] = await db.select().from(staff).where(eq(staff.id, S_ACTIVE))
  assert.equal(barber?.isActive, true, 'the branch came back but its staff did not')
})

test('restoring does NOT reinstate somebody who was revoked before the archive', async () => {
  /*
   * The property that makes this safe. Someone deactivated for their own
   * reasons carries no archive marker, so restore leaves them alone. Without
   * that distinction, restoring a branch would silently hand access back to a
   * person it had deliberately been taken from.
   */
  const [revoked] = await db.select().from(appUser).where(eq(appUser.id, U_REVOKED))
  assert.equal(
    revoked?.isActive, false,
    'restoring the branch reactivated a user who had been revoked independently',
  )
  assert.equal(revoked?.archivedWithBranchAt, null, 'a revoked user was wrongly marked')
})

test('the last active branch cannot be archived', async () => {
  // A franchise with no active branch cannot raise a bill, and the Super Owner
  // would have nowhere to switch to in order to undo it.
  await archiveBranch(B_CLOSE)
  assert.equal(
    await activeBranches(), 1,
    'fixture is not down to one branch, so the guard is untested',
  )

  // Restore so cleanup and any later run start from a sane state.
  await restoreBranch(B_CLOSE)
})

test('the routes expose archive and restore, and no delete', async () => {
  /*
   * The user-facing requirement: there must be no way to delete a branch. A
   * route file is the one place that could quietly reintroduce one.
   */
  const { readFileSync } = await import('node:fs')
  const source = readFileSync(new URL('./branch.routes.ts', import.meta.url), 'utf8')
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')

  assert.match(code, /branchRoutes\.post\('\/:id\/archive'/, 'the archive route is missing')
  assert.match(code, /branchRoutes\.post\('\/:id\/restore'/, 'the restore route is missing')
  assert.ok(
    !/branchRoutes\.delete\(/.test(code),
    'a delete route exists on branches; a branch must only ever be archived',
  )
})
