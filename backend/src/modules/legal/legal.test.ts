import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { eq, sql } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import { appUser, branch, franchise, termsAcceptance } from '../../db/schema/index.js'
import { LEGAL_VERSIONS } from '../../db/schema/legal.js'
import type { Ctx } from '../../lib/context.js'
import * as repo from './legal.repo.js'

/**
 * WHO ACCEPTED THE TERMS, AND WHAT THAT RECORD IS WORTH.
 *
 * The value of this table is entirely in the properties below. A record that
 * can be overwritten, that names a version the client chose, or that resolves
 * the accepter through a join at read time proves nothing at all - and each of
 * those is a plausible-looking change somebody could make later.
 */


/**
 * Drizzle wraps a driver error, so `err.message` is "Failed query: ..." and the
 * PostgresError carrying the trigger's message sits in `cause`. Matching only
 * the top-level message would pass on ANY failure of that statement - including
 * a syntax error - which would make these assertions worthless.
 */
function refusedAsAppendOnly(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e && depth < 5; depth++) {
    const m = (e as { message?: string }).message
    if (typeof m === 'string' && /append-only/i.test(m)) return true
    e = (e as { cause?: unknown }).cause
  }
  return false
}

const F = '00000000-0000-4000-e100-00000000b001'
const F2 = '00000000-0000-4000-e100-00000000b002'
const B = '00000000-0000-4000-e100-00000000b011'
const U = '00000000-0000-4000-e100-00000000b021'

const superOwner: Ctx = {
  userId: U, franchiseId: F, branchId: null, role: 'super_owner',
  email: 'so@legal.test', staffId: null,
}
const otherSalon: Ctx = { ...superOwner, franchiseId: F2 }

async function cleanup() {
  /*
   * The append-only guard refuses DELETE, so the fixture asks for it
   * explicitly - see drizzle/0031. It must be a transaction, because the
   * setting is `set local`.
   *
   * DO NOT go back to dropping the trigger here. That takes an ACCESS
   * EXCLUSIVE lock on terms_acceptance, and since this table has foreign keys
   * to franchise and app_user, every other test file that deletes a franchise
   * or a user has to consult it and blocks behind that lock. It failed seven
   * unrelated tests in a file that passes on its own.
   */
  await db.transaction(async (tx) => {
    await tx.execute(sql`set local app.terms_acceptance_allow_mutation = 'on'`)
    await tx.delete(termsAcceptance).where(eq(termsAcceptance.franchiseId, F))
    await tx.delete(termsAcceptance).where(eq(termsAcceptance.franchiseId, F2))
  })
  await db.delete(appUser).where(eq(appUser.franchiseId, F))
  await db.delete(branch).where(eq(branch.franchiseId, F))
  await db.delete(franchise).where(eq(franchise.id, F))
  await db.delete(franchise).where(eq(franchise.id, F2))
}

before(async () => {
  await cleanup()
  await db.insert(franchise).values([{ id: F, name: 'Legal Test' }, { id: F2, name: 'Other Salon' }])
  await db.insert(branch).values({ id: B, franchiseId: F, code: 'LG01', name: 'Legal Branch' })
  await db.insert(appUser).values({
    id: U, franchiseId: F, branchId: null, role: 'super_owner',
    name: 'Priya Menon', email: 'so@legal.test',
  })
})

after(async () => {
  await cleanup()
  await closeDb()
})

test('a salon that has never accepted is not marked accepted', async () => {
  const status = await repo.acceptanceStatus(superOwner)
  assert.equal(status.accepted, false)
  assert.equal(status.acceptedVersions, null, 'nothing accepted yet, so no versions')
  assert.deepEqual(status.required, LEGAL_VERSIONS, 'the server states what is required')
})

test('the server decides the version - it is never taken from the caller', async () => {
  const row = await repo.recordAcceptance(superOwner, { ipAddress: '1.2.3.4', userAgent: 'test-agent' })

  /*
   * recordAcceptance takes no version argument at all, which is the point:
   * there is no parameter through which a client could name what it was
   * accepting, so it cannot claim to have accepted something nobody was shown.
   */
  assert.equal(row.termsVersion, LEGAL_VERSIONS.terms)
  assert.equal(row.privacyVersion, LEGAL_VERSIONS.privacy)
})

test('the accepter\'s name and email are copied, not joined', async () => {
  const [row] = await db.select().from(termsAcceptance)
    .where(eq(termsAcceptance.franchiseId, F))

  assert.equal(row!.acceptedByName, 'Priya Menon')
  assert.equal(row!.acceptedByEmail, 'so@legal.test')

  /*
   * app_user.email is the credential and IS editable - PATCH /users/:id moves
   * access to a different Google account. If the record resolved the accepter
   * through a join, renaming the user would rewrite who accepted, months after
   * the fact. It must not.
   */
  await db.update(appUser)
    .set({ name: 'Somebody Else', email: 'different@legal.test' })
    .where(eq(appUser.id, U))

  const [after_] = await db.select().from(termsAcceptance)
    .where(eq(termsAcceptance.franchiseId, F))

  assert.equal(after_!.acceptedByName, 'Priya Menon', 'a rename rewrote history')
  assert.equal(after_!.acceptedByEmail, 'so@legal.test', 'an email change rewrote history')

  await db.update(appUser)
    .set({ name: 'Priya Menon', email: 'so@legal.test' })
    .where(eq(appUser.id, U))
})

test('ip address and user agent are recorded', async () => {
  const [row] = await db.select().from(termsAcceptance)
    .where(eq(termsAcceptance.franchiseId, F))
  assert.equal(row!.ipAddress, '1.2.3.4')
  assert.equal(row!.userAgent, 'test-agent')
})

test('acceptance binds the BUSINESS, so a second Super Owner inherits it', async () => {
  /*
   * A colleague appointed later has a different userId but the same franchise.
   * They must not be asked again: the Terms bind the salon, and the salon has
   * already accepted.
   */
  const colleague: Ctx = { ...superOwner, userId: '00000000-0000-4000-e100-00000000b022', email: 'second@legal.test' }
  const status = await repo.acceptanceStatus(colleague)
  assert.equal(status.accepted, true, 'a second Super Owner was asked to accept again')
})

test('one salon\'s acceptance does not count for another', async () => {
  const status = await repo.acceptanceStatus(otherSalon)
  assert.equal(status.accepted, false, 'acceptance leaked across franchises')
})

test('raising a version re-asks, and the superseded row survives', async () => {
  // Simulate the documents moving on, without touching the real constant.
  await db.insert(termsAcceptance).values({
    franchiseId: F2, acceptedById: U,
    acceptedByEmail: 'old@legal.test', acceptedByName: 'Old Signer',
    termsVersion: '1.0', privacyVersion: '1.0',
  })

  const status = await repo.acceptanceStatus(otherSalon)
  assert.equal(status.accepted, false, 'an old version counted as current')
  assert.deepEqual(status.acceptedVersions, { terms: '1.0', privacy: '1.0' },
    'the caller must be able to see what they last agreed to')

  // Accepting the current pair adds a row; it does not replace the old one.
  await repo.recordAcceptance(otherSalon, { ipAddress: null, userAgent: null })

  const all = await db.select().from(termsAcceptance)
    .where(eq(termsAcceptance.franchiseId, F2))
  assert.equal(all.length, 2, 'the superseded acceptance was not preserved')
  assert.ok(all.some((r) => r.termsVersion === '1.0'), 'the old acceptance vanished')
  assert.equal((await repo.acceptanceStatus(otherSalon)).accepted, true)
})

test('the record is append only: the database refuses UPDATE, DELETE and TRUNCATE', async () => {
  const [row] = await db.select().from(termsAcceptance)
    .where(eq(termsAcceptance.franchiseId, F))

  /*
   * Asserted against the DATABASE, not against a convention. "We agreed not to
   * write that query" is a habit, and habits do not survive a refactor or
   * somebody clearing rows out of a console at 11pm. service_role bypasses RLS
   * but it does not bypass a trigger.
   */
  await assert.rejects(
    () => db.update(termsAcceptance)
      .set({ termsVersion: '9.9' })
      .where(eq(termsAcceptance.id, row!.id)),
    refusedAsAppendOnly,
    'UPDATE was permitted; a superseded acceptance can be overwritten',
  )

  await assert.rejects(
    () => db.delete(termsAcceptance).where(eq(termsAcceptance.id, row!.id)),
    refusedAsAppendOnly,
    'DELETE was permitted',
  )

  /*
   * TRUNCATE does not fire a row-level trigger, so the row guard above leaves
   * it open. Caught by testing the guard rather than trusting it - see
   * drizzle/0030.
   */
  await assert.rejects(
    () => db.execute(sql`truncate terms_acceptance`),
    refusedAsAppendOnly,
    'TRUNCATE was permitted; the whole record can be destroyed in one statement',
  )
})

test('the table is in the nightly backup list', async () => {
  const { TABLES_IN_FK_ORDER } = await import('../../jobs/backup.js')
  assert.ok(
    (TABLES_IN_FK_ORDER as readonly string[]).includes('terms_acceptance'),
    'terms_acceptance is not backed up. It is the one record here that cannot '
    + 'be reconstructed from anything else if it is lost.',
  )
})

test('the append-only hatch must be asked for explicitly', async () => {
  const [row] = await db.select().from(termsAcceptance)
    .where(eq(termsAcceptance.franchiseId, F))

  /*
   * The hatch exists so a fixture can tear itself down without DDL. It must
   * stay something a caller has to announce: an ordinary delete, in an
   * ordinary transaction, is still refused.
   */
  await assert.rejects(
    () => db.transaction(async (tx) => {
      await tx.delete(termsAcceptance).where(eq(termsAcceptance.id, row!.id))
    }),
    refusedAsAppendOnly,
    'a plain DELETE succeeded; the guard is no longer doing anything',
  )
})
