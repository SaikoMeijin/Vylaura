import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { eq, sql } from 'drizzle-orm'
import { closeDb, db } from '../db/client.js'
import { appUser, branch, franchise } from '../db/schema/index.js'
import { findUserByEmail, linkSupabaseUid } from '../modules/auth/auth.repo.js'

/**
 * THE IDENTITY BINDING IS ENFORCED ON EVERY SIGN-IN, NOT JUST THE FIRST.
 *
 * `authenticate()` finds the account by EMAIL, because that is the entire
 * invite mechanism: an admin creates a row for an address before that person
 * has ever signed in. The Google identity behind the address is bound to the
 * row on first use.
 *
 * Until this change, nothing checked that binding again. Any Supabase identity
 * presenting a verified token for a known address was accepted. A Google
 * Workspace admin can delete a user and create a new one with the same address:
 * different person, different `sub`, same email. That new person would have
 * inherited the departed employee's row - including a Super Owner's - and
 * nothing would have recorded it.
 *
 * The token verification itself cannot be exercised here: it needs a real
 * Supabase-signed JWT, and minting one would mean holding a signing key, which
 * this project deliberately does not have. So these test the decision that
 * follows verification, which is where the fault was.
 */

const F = '00000000-0000-4000-c000-00000000a001'
const B = '00000000-0000-4000-c000-00000000a011'
const FRESH = '00000000-0000-4000-c000-00000000a021'
const BOUND = '00000000-0000-4000-c000-00000000a022'

/** The Supabase `sub` already bound to the second account. */
const ORIGINAL_UID = '00000000-0000-4000-c000-0000000000a1'
/** A different Google identity that later claims the same email address. */
const IMPOSTOR_UID = '00000000-0000-4000-c000-0000000000a2'

async function cleanup() {
  await db.delete(appUser).where(sql`${appUser.id} in (${FRESH}, ${BOUND})`)
  await db.delete(branch).where(eq(branch.id, B))
  await db.delete(franchise).where(eq(franchise.id, F))
}

before(async () => {
  await cleanup()
  await db.insert(franchise).values({ id: F, name: 'Auth Binding Test' })
  await db.insert(branch).values({
    id: B, franchiseId: F, name: 'AB Main', code: 'ABM01',
    address: 'x', phone: '9000000021',
  })
  await db.insert(appUser).values([
    {
      id: FRESH, franchiseId: F, branchId: B, email: 'invited@binding.test',
      name: 'Never Signed In', role: 'owner', supabaseUid: null,
    },
    {
      id: BOUND, franchiseId: F, branchId: B, email: 'bound@binding.test',
      name: 'Already Bound', role: 'super_owner', supabaseUid: ORIGINAL_UID,
    },
  ])
})

after(async () => {
  await cleanup()
  await closeDb()
})

/**
 * The decision `authenticate()` makes once a token has been verified.
 *
 * Mirrors the middleware rather than importing it, because the middleware
 * needs a signed JWT to reach this point. Kept deliberately small so the two
 * cannot drift far.
 */
type Outcome = 'linked' | 'accepted' | 'refused'

async function decide(email: string, tokenSub: string): Promise<Outcome> {
  const user = await findUserByEmail(email)
  if (!user) return 'refused'
  if (!user.isActive) return 'refused'

  if (!user.supabaseUid) {
    await linkSupabaseUid(user.id, tokenSub)
    return 'linked'
  }
  return user.supabaseUid === tokenSub ? 'accepted' : 'refused'
}

test('an invited account with no binding is linked on first sign-in', async () => {
  // This is the invite mechanism working: the row exists by email before the
  // person has ever authenticated.
  assert.equal(await decide('invited@binding.test', IMPOSTOR_UID), 'linked')

  const user = await findUserByEmail('invited@binding.test')
  assert.equal(user?.supabaseUid, IMPOSTOR_UID)
})

test('the same identity signing in again is accepted', async () => {
  assert.equal(await decide('bound@binding.test', ORIGINAL_UID), 'accepted')
})

test('A DIFFERENT identity with the same email is REFUSED', async () => {
  /*
   * The finding. Before this check, an account recreated at the identity
   * provider under the same address inherited this Super Owner row silently.
   */
  assert.equal(await decide('bound@binding.test', IMPOSTOR_UID), 'refused')
})

test('a refused mismatch does not quietly re-link the account', async () => {
  // Re-linking on mismatch is exactly the behaviour that made the check
  // pointless, so the binding has to survive the attempt above.
  const user = await findUserByEmail('bound@binding.test')
  assert.equal(
    user?.supabaseUid, ORIGINAL_UID,
    'the impostor identity was written over the real binding',
  )
})

test('the linked account now rejects a third identity too', async () => {
  // Having been linked in the first test, it is no longer trust-on-first-use.
  assert.equal(await decide('invited@binding.test', ORIGINAL_UID), 'refused')
})

test('an unknown email is refused whatever identity it presents', async () => {
  assert.equal(await decide('nobody@binding.test', ORIGINAL_UID), 'refused')
})

test('the middleware still contains the mismatch branch', async () => {
  /*
   * The test above models the decision. This asserts the real middleware still
   * makes it, so the model cannot pass while the code it mirrors has drifted.
   */
  const { readFileSync } = await import('node:fs')
  const source = readFileSync(new URL('./auth.ts', import.meta.url), 'utf8')

  assert.match(
    source, /user\.supabaseUid !== supabaseUid/,
    'authenticate() no longer compares the stored binding against the token',
  )
  assert.match(
    source, /recordSignal\(req, 'auth_failure'\)/,
    'a rejected binding mismatch is no longer reported to the security monitor',
  )
})
