import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { eq } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import { appUser, franchise } from '../../db/schema/index.js'
import { emailHolder, updateFranchiseOwner } from './platform.repo.js'

/**
 * HANDING A SALON TO ITS REAL OWNER.
 *
 * The address a Super Owner signs in with is the entire credential - there is
 * no password - so changing it moves access from one Google account to another.
 * Two things have to happen together and BOTH fail silently if forgotten:
 *
 *   1. `supabaseUid` is cleared. It was bound to the previous Google account
 *      and is verified on every later sign-in, so leaving it produces a row
 *      nobody can use and only direct database access can repair.
 *   2. Uniqueness is checked GLOBALLY. app_user_email_uq spans every salon, so
 *      a franchise-scoped check passes and the write then fails on a
 *      constraint.
 */

const F = '00000000-0000-4000-e300-00000000c001'
const F_OTHER = '00000000-0000-4000-e300-00000000c002'
const OWNER = '00000000-0000-4000-e300-00000000c011'
const STAFF = '00000000-0000-4000-e300-00000000c012'
const OUTSIDER = '00000000-0000-4000-e300-00000000c013'

async function cleanup() {
  await db.delete(appUser).where(eq(appUser.franchiseId, F))
  await db.delete(appUser).where(eq(appUser.franchiseId, F_OTHER))
  await db.delete(franchise).where(eq(franchise.id, F))
  await db.delete(franchise).where(eq(franchise.id, F_OTHER))
}

before(async () => {
  await cleanup()
  await db.insert(franchise).values([
    { id: F, name: 'Handover Salon' },
    { id: F_OTHER, name: 'Another Salon' },
  ])
  await db.insert(appUser).values([
    {
      id: OWNER, franchiseId: F, branchId: null, role: 'super_owner',
      name: 'Placeholder Owner', email: 'placeholder@handover.test',
      // Already signed in once, so the binding exists and must be cleared.
      supabaseUid: '00000000-0000-4000-e300-00000000c0a1',
    },
    {
      id: STAFF, franchiseId: F, branchId: null, role: 'owner',
      name: 'Not The Super Owner', email: 'owner@handover.test',
    },
    {
      id: OUTSIDER, franchiseId: F_OTHER, branchId: null, role: 'super_owner',
      name: 'Someone Elses Owner', email: 'taken@another.test',
    },
  ])
})

after(async () => {
  await cleanup()
  await closeDb()
})

test('changing the email clears the identity binding', async () => {
  const row = await updateFranchiseOwner(F, OWNER, { email: 'real.owner@handover.test' })
  assert.equal(row?.email, 'real.owner@handover.test')

  const [after_] = await db.select().from(appUser).where(eq(appUser.id, OWNER))

  /*
   * THE HALF THAT FAILS SILENTLY. Left in place, the new Google account arrives
   * with a different `sub`, fails the binding check that runs on every sign-in,
   * and is refused as an expired session - a row nobody can use, repairable
   * only with direct database access.
   */
  assert.equal(
    after_!.supabaseUid, null,
    'supabaseUid survived an email change; the new owner cannot sign in',
  )
})

test('changing only the name leaves the binding alone', async () => {
  await db.update(appUser)
    .set({ supabaseUid: '00000000-0000-4000-e300-00000000c0a2' })
    .where(eq(appUser.id, OWNER))

  await updateFranchiseOwner(F, OWNER, { name: 'Real Owner' })

  const [after_] = await db.select().from(appUser).where(eq(appUser.id, OWNER))
  assert.equal(after_!.name, 'Real Owner')
  /*
   * Correcting a spelling must not sign somebody out. Clearing the binding on
   * every patch would do exactly that.
   */
  assert.notEqual(
    after_!.supabaseUid, null,
    'a name change cleared the sign-in binding and logged the owner out',
  )
})

test('an address held anywhere on the platform is detected, not just in this salon', async () => {
  /*
   * app_user_email_uq is global. A franchise-scoped check would find nothing
   * here and let the write fail on a constraint instead - and the natural
   * "already used by X" error would name a person in another business.
   */
  const holder = await emailHolder('taken@another.test')
  assert.ok(holder, 'an address in another franchise was not found')
  assert.equal(holder.id, OUTSIDER)
  assert.equal(holder.franchiseId, F_OTHER)
})

test('the write is scoped to a super_owner of THIS franchise', async () => {
  assert.equal(
    await updateFranchiseOwner(F_OTHER, OWNER, { email: 'wrong@handover.test' }),
    null,
    'an owner was editable through the wrong franchise id',
  )

  assert.equal(
    await updateFranchiseOwner(F, STAFF, { email: 'wrong@handover.test' }),
    null,
    'a non-super_owner was editable through the owner route',
  )

  const [untouched] = await db.select().from(appUser).where(eq(appUser.id, STAFF))
  assert.equal(untouched!.email, 'owner@handover.test')
})
