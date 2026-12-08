import {
  createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual,
} from 'node:crypto'
import { env } from '../config/env.js'

/**
 * Encrypting the things that would be worst to leak from a database row.
 *
 * There is exactly one of those today: a salon's Google refresh token, which
 * grants management access to their Google Business Profile for as long as it
 * is valid. Disk encryption alone does not cover it - a leaked backup file, a
 * mis-scoped read, or anyone who can run a SELECT would have the token in plain
 * text. This puts a key the database does not hold between them and it.
 *
 * AES-256-GCM, because it authenticates as well as encrypts: a row somebody has
 * tampered with fails to decrypt rather than decrypting to something else.
 *
 * The stored form is `v1.<iv>.<tag>.<ciphertext>`, all base64url. The version
 * prefix is there so a future key rotation can recognise and re-wrap old values
 * instead of guessing at them.
 */

const VERSION = 'v1'
const IV_BYTES = 12

/**
 * Reads the key, and refuses clearly rather than half-working.
 *
 * A 32-byte key as 64 hex characters. Generate one with:
 *   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 */
function key(): Buffer {
  const raw = env.TOKEN_ENCRYPTION_KEY
  if (!raw) {
    throw new Error(
      'TOKEN_ENCRYPTION_KEY is not set. It is required before a salon can '
      + 'connect its Google Business Profile, because the refresh token is '
      + 'stored encrypted. Generate one with: '
      + 'node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"',
    )
  }
  const buffer = Buffer.from(raw, 'hex')
  if (buffer.byteLength !== 32) {
    throw new Error(
      `TOKEN_ENCRYPTION_KEY must be 64 hex characters (32 bytes); got ${buffer.byteLength} bytes.`,
    )
  }
  return buffer
}

/** True when a key is configured, so a caller can degrade rather than throw. */
export function canEncrypt(): boolean {
  try {
    key()
    return true
  } catch {
    return false
  }
}

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key(), iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()

  return [
    VERSION,
    iv.toString('base64url'),
    tag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.')
}

/**
 * Returns null rather than throwing on anything malformed or tampered with.
 *
 * The callers are a polling job and a settings screen, and neither is improved
 * by an exception: a token that will not decrypt is a connection that needs
 * setting up again, which is a state the product already has to handle.
 */
export function decryptSecret(stored: string | null | undefined): string | null {
  if (!stored) return null

  const parts = stored.split('.')
  if (parts.length !== 4 || parts[0] !== VERSION) return null

  try {
    const iv = Buffer.from(parts[1]!, 'base64url')
    const tag = Buffer.from(parts[2]!, 'base64url')
    const ciphertext = Buffer.from(parts[3]!, 'base64url')

    const decipher = createDecipheriv('aes-256-gcm', key(), iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

/**
 * A signed, expiring OAuth `state` value.
 *
 * The state travels to Google and back through the customer's browser, so it
 * cannot be trusted on the way back unless it is signed. Without this, anyone
 * could hand a salon a crafted link that attaches THEIR Google account to that
 * salon's branch, or attaches the salon's account to a branch they do not own.
 *
 * Carries the branch and franchise it was issued for, so the connect step can
 * check that the caller finishing the flow is the one who started it.
 */
export type OAuthState = { branchId: string; franchiseId: string; expiresAt: number }

const STATE_TTL_MS = 15 * 60_000

export function signState(payload: Omit<OAuthState, 'expiresAt'>): string {
  const body: OAuthState = { ...payload, expiresAt: Date.now() + STATE_TTL_MS }
  const encoded = Buffer.from(JSON.stringify(body)).toString('base64url')
  const mac = createHmac('sha256', key()).update(encoded).digest('base64url')
  return `${encoded}.${mac}`
}

/** Null for anything unsigned, tampered with, or expired. */
export function verifyState(state: string | undefined): OAuthState | null {
  if (!state) return null
  const [encoded, mac] = state.split('.')
  if (!encoded || !mac) return null

  try {
    const expected = createHmac('sha256', key()).update(encoded).digest('base64url')
    const a = Buffer.from(mac)
    const b = Buffer.from(expected)
    // Length check first: timingSafeEqual throws on a mismatch.
    if (a.byteLength !== b.byteLength || !timingSafeEqual(a, b)) return null

    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString()) as OAuthState
    if (typeof parsed.expiresAt !== 'number' || parsed.expiresAt < Date.now()) return null
    if (!parsed.branchId || !parsed.franchiseId) return null
    return parsed
  } catch {
    return null
  }
}
