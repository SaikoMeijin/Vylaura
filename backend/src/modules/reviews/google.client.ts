import { env } from '../../config/env.js'
import { logger } from '../../lib/logger.js'

/**
 * Google Business Profile API client.
 *
 * BLOCKED ON APPROVAL: the reviews endpoints need the `business.manage` scope,
 * which is RESTRICTED - Google requires a full verification review (privacy
 * policy, demo video, sometimes a paid security assessment) before granting
 * it. Written against the real API so the credentials drop straight in.
 *
 * Quota matters here. The default is a few hundred requests per day per
 * project, so polling 25 branches every 15 minutes (2,400 calls) would blow
 * through it. The poller runs hourly instead - reviews do not arrive fast
 * enough to justify more, and an hourly cadence at 25 branches is 600 calls.
 */

const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const REVIEWS_BASE = 'https://mybusiness.googleapis.com/v4'

/**
 * Whether the SERVER can talk to Google at all.
 *
 * Says nothing about whether a given salon has connected: each branch holds its
 * own refresh token now, and the platform-wide one is a legacy fallback for a
 * single-tenant setup that predates per-salon connections.
 */
export function isConfigured(): boolean {
  return Boolean(env.GOOGLE_BUSINESS_CLIENT_ID && env.GOOGLE_BUSINESS_CLIENT_SECRET)
}

/**
 * Access tokens, cached PER REFRESH TOKEN.
 *
 * Previously a single module-level cache, which was correct while there was one
 * platform credential and silently wrong the moment branches brought their own:
 * the first salon to poll would populate it and every other salon would then
 * make calls against that salon's Google account. Keying on the refresh token
 * makes that impossible.
 */
const tokenCache = new Map<string, { value: string; expiresAt: number }>()

/** Test seam, and used when a token is revoked so a stale one cannot linger. */
export function forgetAccessToken(refreshToken: string) {
  tokenCache.delete(refreshToken)
}

/**
 * Exchanges a refresh token for an access token.
 *
 * Takes the refresh token as an argument rather than reading the environment,
 * because it belongs to a branch. Cached until a minute before expiry.
 */
type AccessToken =
  | { ok: true; token: string }
  /** `revoked`: Google will never accept this refresh token again. */
  | { ok: false; revoked: boolean }

async function getAccessToken(refreshToken: string): Promise<AccessToken> {
  const cached = tokenCache.get(refreshToken)
  if (cached && cached.expiresAt > Date.now() + 60_000) return { ok: true, token: cached.value }
  if (!isConfigured()) return { ok: false, revoked: false }

  const body = new URLSearchParams({
    client_id: env.GOOGLE_BUSINESS_CLIENT_ID!,
    client_secret: env.GOOGLE_BUSINESS_CLIENT_SECRET!,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  })

  let res: Response
  try {
    res = await fetch(OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(15_000),
    })
  } catch (err) {
    // A network failure or timeout says nothing about the token itself. This
    // used to escape uncaught from every caller.
    logger.warn({ err }, 'Google token refresh request failed')
    return { ok: false, revoked: false }
  }

  if (!res.ok) {
    /*
     * `invalid_grant` is Google's answer when the salon revoked access, changed
     * their password, the grant expired, or the account is gone. It is
     * PERMANENT: no retry will ever succeed. It used to be reported as a
     * temporary failure, so the poller retried it every hour forever and the
     * "Reconnect Google" notice in Settings never appeared - the branch looked
     * connected while nothing was being read.
     */
    const json = (await res.json().catch(() => ({}))) as { error?: string }
    const revoked = json.error === 'invalid_grant'
    logger.error({ status: res.status, error: json.error }, 'Google token refresh failed')
    return { ok: false, revoked }
  }

  const json = (await res.json()) as { access_token?: string; expires_in?: number }
  if (!json.access_token) return { ok: false, revoked: false }

  tokenCache.set(refreshToken, {
    value: json.access_token,
    expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000,
  })
  return { ok: true, token: json.access_token }
}

export const REVOKED_MESSAGE =
  'Google no longer accepts this connection: access was revoked, the password changed, or it expired. Reconnect the branch.'

/** The failure a caller reports when no access token could be had. */
function tokenFailure(t: { revoked: boolean }) {
  return t.revoked
    ? { ok: false as const, error: REVOKED_MESSAGE, retryable: false, revoked: true }
    : { ok: false as const, error: 'Could not obtain a Google access token.', retryable: true }
}

/** One review, reduced to the fields the product stores. */
export type GoogleReview = {
  externalId: string
  authorName: string | null
  rating: number
  text: string | null
  postedAt: Date | null
  /** True when this review already carries a reply, so we never post twice. */
  hasReply: boolean
}

/** Google sends the rating as a word. */
const STAR_WORDS: Record<string, number> = {
  ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5,
}

export async function fetchReviews(refreshToken: string, locationName: string): Promise<
  | { ok: true; reviews: GoogleReview[] }
  | { ok: false; error: string; retryable: boolean; revoked?: boolean }
> {
  if (!isConfigured()) {
    return { ok: false, error: 'Google Business Profile is not configured yet.', retryable: false }
  }

  const access = await getAccessToken(refreshToken)
  if (!access.ok) return tokenFailure(access)
  const token = access.token

  try {
    const res = await fetch(`${REVIEWS_BASE}/${locationName}/reviews`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20_000),
    })

    if (!res.ok) {
      const retryable = res.status === 429 || res.status >= 500
      logger.warn({ status: res.status, locationName }, 'Google reviews fetch failed')
      return { ok: false, error: `HTTP ${res.status}`, retryable }
    }

    const json = (await res.json()) as {
      reviews?: {
        reviewId?: string
        reviewer?: { displayName?: string }
        starRating?: string
        comment?: string
        createTime?: string
        reviewReply?: { comment?: string }
      }[]
    }

    const reviews: GoogleReview[] = (json.reviews ?? [])
      .filter((r) => r.reviewId && r.starRating)
      .map((r) => ({
        externalId: r.reviewId!,
        authorName: r.reviewer?.displayName ?? null,
        // Google sends "FIVE", not 5.
        rating: STAR_WORDS[r.starRating!] ?? 0,
        text: r.comment ?? null,
        postedAt: r.createTime ? new Date(r.createTime) : null,
        hasReply: Boolean(r.reviewReply?.comment),
      }))
      .filter((r) => r.rating > 0)

    return { ok: true, reviews }
  } catch (err) {
    logger.warn({ err, locationName }, 'Google reviews request failed')
    return { ok: false, error: String(err), retryable: true }
  }
}

/**
 * Publishes the reply. Google allows exactly ONE reply per review - posting
 * again overwrites the previous one rather than adding a second.
 */
export async function postReply(
  refreshToken: string,
  locationName: string,
  reviewId: string,
  comment: string,
): Promise<
  { ok: true } | { ok: false; error: string; retryable: boolean; revoked?: boolean }
> {
  if (!isConfigured()) {
    return { ok: false, error: 'Google Business Profile is not configured yet.', retryable: false }
  }

  const access = await getAccessToken(refreshToken)
  if (!access.ok) return tokenFailure(access)
  const token = access.token

  try {
    const res = await fetch(`${REVIEWS_BASE}/${locationName}/reviews/${reviewId}/reply`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ comment }),
      signal: AbortSignal.timeout(20_000),
    })

    if (!res.ok) {
      const retryable = res.status === 429 || res.status >= 500
      return { ok: false, error: `HTTP ${res.status}`, retryable }
    }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: String(err), retryable: true }
  }
}

/** A location the connected Google account manages, as offered to the owner. */
export type GoogleLocation = {
  /** The form the reviews API wants: `accounts/{a}/locations/{l}`. */
  id: string
  title: string
  address: string | null
}

const ACCOUNTS_URL = 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts'
const LOCATIONS_BASE = 'https://mybusinessbusinessinformation.googleapis.com/v1'

/**
 * The business locations this connection can reach, so the owner can PICK one.
 *
 * Exists because the reviews API addresses a location as
 * `accounts/{account}/locations/{location}`, and Google shows a salon owner
 * neither number anywhere in its own interface. Asking them to type it meant
 * the feature could not actually be set up.
 *
 * Reads only the name, title and street address of each location - enough to
 * recognise their own salon in a list - and stores nothing: the route saves
 * only the id the owner chooses. First page of each of the first few accounts;
 * a salon owner manages a handful of locations, not hundreds.
 */
export async function listLocations(refreshToken: string): Promise<
  | { ok: true; locations: GoogleLocation[] }
  | { ok: false; error: string; retryable: boolean; revoked?: boolean }
> {
  if (!isConfigured()) {
    return { ok: false, error: 'Google Business Profile is not configured yet.', retryable: false }
  }

  const access = await getAccessToken(refreshToken)
  if (!access.ok) return tokenFailure(access)
  const headers = { Authorization: `Bearer ${access.token}` }

  try {
    const accountsRes = await fetch(`${ACCOUNTS_URL}?pageSize=20`, {
      headers, signal: AbortSignal.timeout(20_000),
    })
    if (!accountsRes.ok) {
      logger.warn({ status: accountsRes.status }, 'Google accounts list failed')
      return { ok: false, error: `HTTP ${accountsRes.status}`, retryable: accountsRes.status >= 500 }
    }
    const { accounts = [] } = (await accountsRes.json()) as { accounts?: { name?: string }[] }

    const locations: GoogleLocation[] = []
    for (const account of accounts.slice(0, 5)) {
      if (!account.name) continue
      const url = `${LOCATIONS_BASE}/${account.name}/locations`
        + '?readMask=name,title,storefrontAddress&pageSize=100'
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) })
      if (!res.ok) {
        logger.warn({ status: res.status }, 'Google locations list failed')
        continue
      }
      const json = (await res.json()) as {
        locations?: {
          name?: string
          title?: string
          storefrontAddress?: { addressLines?: string[]; locality?: string }
        }[]
      }
      for (const loc of json.locations ?? []) {
        if (!loc.name) continue
        const a = loc.storefrontAddress
        const address = [...(a?.addressLines ?? []), a?.locality].filter(Boolean).join(', ')
        locations.push({
          // Business Information names a location `locations/{l}`; the reviews
          // API wants it under its account.
          id: `${account.name}/${loc.name}`,
          title: loc.title ?? loc.name,
          address: address || null,
        })
      }
    }
    return { ok: true, locations }
  } catch (err) {
    logger.warn({ err }, 'Google locations request failed')
    return { ok: false, error: String(err), retryable: true }
  }
}
