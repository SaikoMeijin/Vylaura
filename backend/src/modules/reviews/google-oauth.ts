import { env } from '../../config/env.js'
import { AppError } from '../../lib/errors.js'
import { logger } from '../../lib/logger.js'
import { canEncrypt, encryptSecret, signState, verifyState } from '../../lib/crypto.js'

/**
 * A salon connecting ITS OWN Google Business Profile.
 *
 * WHY THE CALLBACK GOES TO THE FRONTEND. Google finishes the flow by navigating
 * the salon owner's browser to a redirect URI. A browser navigation carries no
 * Authorization header, so if that landed on this API the request would be
 * anonymous and the endpoint would have to accept unauthenticated writes - which
 * is exactly the hole the rest of this codebase is built to avoid.
 *
 * Instead the redirect lands on a page in the dashboard, which already holds a
 * Supabase session, and that page posts the code back on a normal authenticated
 * request. The whole flow stays inside the existing auth model, and nothing new
 * is exposed.
 *
 * WHY THE STATE IS SIGNED. It travels through the browser and cannot be trusted
 * on the way back. Unsigned, anyone could hand an owner a crafted link that
 * attaches their own Google account to that salon's branch, or attaches the
 * salon's account to a branch they do not own. The state is an HMAC over the
 * branch and franchise it was issued for, with a fifteen-minute life.
 */

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SCOPE = 'https://www.googleapis.com/auth/business.manage'

export function oauthConfigured(): boolean {
  return Boolean(
    env.GOOGLE_BUSINESS_CLIENT_ID
    && env.GOOGLE_BUSINESS_CLIENT_SECRET
    && env.GOOGLE_BUSINESS_REDIRECT_URI
    && canEncrypt(),
  )
}

/** What is missing, in a sentence an operator can act on. */
export function whyNotConfigured(): string | null {
  if (!env.GOOGLE_BUSINESS_CLIENT_ID || !env.GOOGLE_BUSINESS_CLIENT_SECRET) {
    return 'GOOGLE_BUSINESS_CLIENT_ID and GOOGLE_BUSINESS_CLIENT_SECRET are not set on the server.'
  }
  if (!env.GOOGLE_BUSINESS_REDIRECT_URI) {
    return 'GOOGLE_BUSINESS_REDIRECT_URI is not set on the server.'
  }
  if (!canEncrypt()) {
    return 'TOKEN_ENCRYPTION_KEY is not set on the server, so a refresh token cannot be stored safely.'
  }
  return null
}

export function buildAuthUrl(branchId: string, franchiseId: string): string {
  const reason = whyNotConfigured()
  if (reason) throw new AppError('BUSINESS_RULE', reason)

  const params = new URLSearchParams({
    client_id: env.GOOGLE_BUSINESS_CLIENT_ID!,
    redirect_uri: env.GOOGLE_BUSINESS_REDIRECT_URI!,
    response_type: 'code',
    scope: SCOPE,
    /*
     * `offline` is what produces a refresh token at all, and `consent` forces
     * Google to issue a NEW one. Without the prompt, a salon reconnecting an
     * account they have authorised before gets an access token and no refresh
     * token, and the connection silently stops working an hour later.
     */
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state: signState({ branchId, franchiseId }),
  })

  return `${AUTH_URL}?${params.toString()}`
}

export type ExchangeResult = {
  /** Already encrypted, ready to store. */
  refreshTokenEncrypted: string
  accountEmail: string | null
}

/**
 * Trades the one-time code for a refresh token.
 *
 * Verifies the state FIRST, before the code is spent, so a forged or expired
 * state costs nothing and tells an attacker nothing.
 */
export async function exchangeCode(input: {
  code: string
  state: string
  branchId: string
  franchiseId: string
}): Promise<ExchangeResult> {
  const reason = whyNotConfigured()
  if (reason) throw new AppError('BUSINESS_RULE', reason)

  const state = verifyState(input.state)
  if (!state) {
    throw new AppError(
      'VALIDATION_FAILED',
      'That connection link has expired or is not valid. Start again from Settings.',
    )
  }

  /*
   * The state says which branch the flow was started for. If it disagrees with
   * the branch being connected, or with the caller's own franchise, something
   * is wrong and nothing should be attached.
   */
  if (state.branchId !== input.branchId || state.franchiseId !== input.franchiseId) {
    throw new AppError('WRONG_BRANCH', 'That connection was started for a different branch.')
  }

  const body = new URLSearchParams({
    code: input.code,
    client_id: env.GOOGLE_BUSINESS_CLIENT_ID!,
    client_secret: env.GOOGLE_BUSINESS_CLIENT_SECRET!,
    redirect_uri: env.GOOGLE_BUSINESS_REDIRECT_URI!,
    grant_type: 'authorization_code',
  })

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(20_000),
  })

  if (!res.ok) {
    // The response body can echo the client secret back in an error; log the
    // status only.
    logger.error({ status: res.status }, 'google oauth code exchange failed')
    throw new AppError(
      'BUSINESS_RULE',
      'Google refused the connection. Try again from Settings.',
    )
  }

  const json = (await res.json()) as { refresh_token?: string; id_token?: string }

  if (!json.refresh_token) {
    /*
     * Google returns no refresh token when the account has already granted this
     * app access and `prompt=consent` was not honoured. Telling the owner to
     * remove the app and retry is the only thing that actually fixes it.
     */
    throw new AppError(
      'BUSINESS_RULE',
      'Google did not return a lasting connection. Remove Vylaura at '
      + 'myaccount.google.com/permissions and connect again.',
    )
  }

  return {
    refreshTokenEncrypted: encryptSecret(json.refresh_token),
    accountEmail: emailFromIdToken(json.id_token),
  }
}

/**
 * The account that authorised, for display only.
 *
 * NOT VERIFIED, and deliberately not used for any decision. The id token comes
 * straight from Google over TLS on a server-to-server call, so it is good
 * enough to show an owner which account they connected, but nothing is
 * authorised on the strength of it.
 */
function emailFromIdToken(idToken: string | undefined): string | null {
  if (!idToken) return null
  try {
    const payload = idToken.split('.')[1]
    if (!payload) return null
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
      email?: string
    }
    return typeof claims.email === 'string' ? claims.email : null
  } catch {
    return null
  }
}

/**
 * Tells Google to forget the grant, so disconnecting in Vylaura actually
 * revokes rather than merely deleting our copy of the token.
 *
 * Never throws: the local row is cleared either way, and a salon that has
 * already revoked at Google's end must still be able to disconnect here.
 */
export async function revokeToken(refreshToken: string): Promise<boolean> {
  try {
    const res = await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: refreshToken }),
      signal: AbortSignal.timeout(10_000),
    })
    return res.ok
  } catch {
    return false
  }
}
