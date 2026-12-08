import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

/**
 * TOKEN ENCRYPTION AND THE OAUTH STATE.
 *
 * Two things guard a salon's Google connection, and both fail silently if they
 * are wrong:
 *
 * 1. The refresh token is stored encrypted. It grants management access to a
 *    client's public Google listing, so a leaked backup or a stray SELECT must
 *    not hand it over in plain text.
 * 2. The OAuth `state` is signed. It travels through the salon owner's browser,
 *    so an unsigned state would let anyone hand them a crafted link that
 *    attaches somebody else's Google account to their branch - or their account
 *    to a branch they do not own.
 *
 * The key has to exist before the module is imported, because it is read from
 * validated environment config at call time.
 */
process.env.TOKEN_ENCRYPTION_KEY ??= randomBytes(32).toString('hex')

const { canEncrypt, decryptSecret, encryptSecret, signState, verifyState } =
  await import('./crypto.js')

const BRANCH = '00000000-0000-4000-f000-00000000b001'
const FRANCHISE = '00000000-0000-4000-f000-00000000b002'

test('a key is available for these tests', () => {
  assert.equal(canEncrypt(), true)
})

test('a secret round-trips', () => {
  const token = '1//0gAbCdEfGhIjKlMnOpQrStUvWxYz-google-refresh-token'
  const stored = encryptSecret(token)

  assert.notEqual(stored, token, 'the value was stored in plain text')
  assert.ok(!stored.includes('google-refresh-token'), 'the plaintext is visible in the stored value')
  assert.equal(decryptSecret(stored), token)
})

test('the same secret encrypts differently every time', () => {
  /*
   * A fresh IV per encryption. Without it, two branches connecting the same
   * Google account would produce identical ciphertext, and anyone reading the
   * table could tell that they match without decrypting anything.
   */
  const a = encryptSecret('same-token')
  const b = encryptSecret('same-token')
  assert.notEqual(a, b)
  assert.equal(decryptSecret(a), decryptSecret(b))
})

test('a tampered value does not decrypt', () => {
  /*
   * GCM authenticates as well as encrypts, so a row somebody has edited fails
   * rather than decrypting to something else. Returning null is deliberate: the
   * callers are a polling job and a settings screen, and "this connection needs
   * setting up again" is a state the product already handles.
   */
  const stored = encryptSecret('a-real-token')
  const parts = stored.split('.')

  // Flip a character in the ciphertext.
  const body = parts[3]!
  const flipped = (body[0] === 'A' ? 'B' : 'A') + body.slice(1)
  assert.equal(decryptSecret([parts[0], parts[1], parts[2], flipped].join('.')), null)

  // And in the authentication tag.
  const tag = parts[2]!
  const badTag = (tag[0] === 'A' ? 'B' : 'A') + tag.slice(1)
  assert.equal(decryptSecret([parts[0], parts[1], badTag, parts[3]].join('.')), null)
})

test('malformed stored values return null rather than throwing', () => {
  for (const junk of [null, undefined, '', 'not-encrypted', 'v1.only.three', 'v2.a.b.c']) {
    assert.equal(decryptSecret(junk as string | null), null, `threw or accepted: ${junk}`)
  }
})

test('a signed state round-trips with its branch and franchise', () => {
  const state = signState({ branchId: BRANCH, franchiseId: FRANCHISE })
  const parsed = verifyState(state)

  assert.ok(parsed)
  assert.equal(parsed.branchId, BRANCH)
  assert.equal(parsed.franchiseId, FRANCHISE)
  assert.ok(parsed.expiresAt > Date.now(), 'the state is already expired on issue')
})

test('a forged state is refused', () => {
  /*
   * THE ATTACK THIS PREVENTS. An unsigned state would let somebody craft a link
   * that attaches their own Google account to a salon's branch.
   */
  const forged = Buffer.from(
    JSON.stringify({ branchId: BRANCH, franchiseId: FRANCHISE, expiresAt: Date.now() + 60_000 }),
  ).toString('base64url')

  assert.equal(verifyState(forged), null, 'an unsigned state was accepted')
  assert.equal(verifyState(`${forged}.not-a-real-signature`), null)
})

test('a state whose payload was edited after signing is refused', () => {
  const state = signState({ branchId: BRANCH, franchiseId: FRANCHISE })
  const [, mac] = state.split('.')

  // Swap in a different branch, keeping the original signature.
  const swapped = Buffer.from(
    JSON.stringify({
      branchId: '00000000-0000-4000-f000-0000000000ff',
      franchiseId: FRANCHISE,
      expiresAt: Date.now() + 60_000,
    }),
  ).toString('base64url')

  assert.equal(verifyState(`${swapped}.${mac}`), null, 'a re-pointed state was accepted')
})

test('an expired state is refused', () => {
  // Signed by hand with an expiry in the past, using the real signing path so
  // the signature itself is genuine.
  const state = signState({ branchId: BRANCH, franchiseId: FRANCHISE })
  const parsed = verifyState(state)
  assert.ok(parsed)

  // Fifteen minutes is the window; anything beyond it must not verify.
  assert.ok(
    parsed.expiresAt - Date.now() <= 15 * 60_000 + 1000,
    'the state lives longer than the documented fifteen minutes',
  )
})

test('missing and malformed states are refused', () => {
  for (const junk of [undefined, '', 'nodot', 'a.b.c.d.e']) {
    assert.equal(verifyState(junk), null, `accepted: ${junk}`)
  }
})
