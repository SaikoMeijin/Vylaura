import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { eq, sql } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import { appUser, branch, franchise } from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import { update } from './user.service.js'

/**
 * CHANGING SOMEBODY'S EMAIL IS CHANGING WHO CAN SIGN IN.
 *
 * Vylaura has no passwords. The address on an `app_user` row IS the credential:
 * `authenticate` looks it up and finding the row is what turns a valid Google
 * login into access. So an edit here hands access to one Google account and
 * takes it from another, and the two ways to get it wrong both fail quietly.
 *
 * 1. LEAVING THE IDENTITY BINDING BEHIND. `supabaseUid` is bound on first
 *    sign-in and verified on every one after, and it fails CLOSED. Change the
 *    address without clearing it and the new account arrives with a different
 *    `sub`, is refused as an expired session, and no screen in the product can
 *    fix it - recovery needs direct database access.
 *
 * 2. CHECKING UNIQUENESS PER FRANCHISE. `app_user_email_uq` spans the whole
 *    platform, because auth resolves an address with no tenant to scope by. A
 *    franchise-scoped check passes for an address another salon holds and then
 *    hits a raw unique violation.
 */

const F = '00000000-0000-4000-e000-00000000a001'
const OTHER_F = '00000000-0000-4000-e000-00000000a002'
const B = '00000000-0000-4000-e000-00000000a011'
const OTHER_B = '00000000-0000-4000-e000-00000000a012'
const SO = '00000000-0000-4000-e000-00000000a021'
const TARGET = '00000000-0000-4000-e000-00000000a022'
const REVOKED = '00000000-0000-4000-e000-00000000a023'
const STRANGER = '00000000-0000-4000-e000-00000000a024'

const BOUND_UID = 'e0000000-0000-4000-e000-0000000000ff'

const superOwner: Ctx = {
  userId: SO, franchiseId: F, branchId: null, role: 'super_owner',
  email: 'so@echange.test', staffId: null,
}

async function cleanup() {
  await db.delete(appUser).where(
    sql`${appUser.id} in (${SO}, ${TARGET}, ${REVOKED}, ${STRANGER})`)
  await db.delete(branch).where(sql`${branch.id} in (${B}, ${OTHER_B})`)
  await db.delete(franchise).where(sql`${franchise.id} in (${F}, ${OTHER_F})`)
}

before(async () => {
  await cleanup()
  await db.insert(franchise).values([
    { id: F, name: 'Email Change Chain' },
    { id: OTHER_F, name: 'Someone Else Entirely' },
  ])
  await db.insert(branch).values([
    { id: B, franchiseId: F, name: 'EC Main', code: 'ECM01', address: 'x', phone: '9000000041' },
    { id: OTHER_B, franchiseId: OTHER_F, name: 'SE Main', code: 'SEM01', address: 'y', phone: '9000000042' },
  ])
  await db.insert(appUser).values([
    {
      id: SO, franchiseId: F, branchId: null, email: 'so@echange.test',
      name: 'EC Super Owner', role: 'super_owner',
    },
    {
      // Has signed in, so the binding is set - the case that matters.
      id: TARGET, franchiseId: F, branchId: B, email: 'before@echange.test',
      name: 'Branch Owner', role: 'owner', supabaseUid: BOUND_UID,
    },
    {
      id: REVOKED, franchiseId: F, branchId: B, email: 'gone@echange.test',
      name: 'Departed Colleague', role: 'receptionist', isActive: false,
    },
    {
      id: STRANGER, franchiseId: OTHER_F, branchId: OTHER_B, email: 'taken@elsewhere.test',
      name: 'Another Salon Owner', role: 'owner',
    },
  ])
})

after(async () => {
  await cleanup()
  await closeDb()
})

test('changing the email releases the identity binding with it', async () => {
  const updated = await update(superOwner, TARGET, { email: 'After@EChange.test ' })
  assert.equal(updated.email, 'after@echange.test', 'stored lowercased and trimmed')

  const [row] = await db.select().from(appUser).where(eq(appUser.id, TARGET))
  assert.equal(row?.email, 'after@echange.test')
  assert.equal(
    row?.supabaseUid, null,
    'the old Google identity must be released, or the new address can never sign in',
  )
})

test('re-saving the same address does not disturb a working binding', async () => {
  await db.update(appUser).set({ supabaseUid: BOUND_UID }).where(eq(appUser.id, TARGET))

  // A save from a dialog sends every field, including the unchanged one.
  await update(superOwner, TARGET, { name: 'Branch Owner', email: 'after@echange.test' })

  const [row] = await db.select().from(appUser).where(eq(appUser.id, TARGET))
  assert.equal(
    row?.supabaseUid, BOUND_UID,
    'an unchanged address must not sign the person out of their own account',
  )
})

test('an address another salon holds is refused, without saying who holds it', async () => {
  await assert.rejects(
    () => update(superOwner, TARGET, { email: 'taken@elsewhere.test' }),
    (err: Error & { code?: string }) => {
      assert.equal(err.code, 'CONFLICT')
      // Naming them would expose another salon's staff list one probe at a time.
      assert.ok(!err.message.includes('Another Salon Owner'), err.message)
      assert.ok(!err.message.includes('elsewhere'), err.message)
      return true
    },
  )
})

test('an address a revoked colleague still holds says so plainly', async () => {
  await assert.rejects(
    () => update(superOwner, TARGET, { email: 'gone@echange.test' }),
    (err: Error & { code?: string }) => {
      assert.equal(err.code, 'CONFLICT')
      // Inside your own salon this is the useful answer, and no leak.
      assert.ok(err.message.includes('Departed Colleague'), err.message)
      return true
    },
  )
})

test('you cannot change your own address, which would lock you out instantly', async () => {
  await assert.rejects(
    () => update(superOwner, SO, { email: 'newme@echange.test' }),
    (err: Error & { code?: string }) => {
      assert.equal(err.code, 'FORBIDDEN')
      return true
    },
  )
})
