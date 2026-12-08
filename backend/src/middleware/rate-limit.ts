import type { NextFunction, Request, Response } from 'express'
import { AppError } from '../lib/errors.js'

/**
 * Fixed-window rate limiting, in process.
 *
 * WHAT THIS IS FOR: stopping one client hammering the API - a runaway retry
 * loop, someone walking invoice ids, a script pulling the customer list in a
 * tight loop. Without it a single caller could exhaust the connection pool and
 * take billing down for everyone in the salon.
 *
 * WHAT IT IS NOT: a defence against a distributed attack, and not a shared
 * limit. The counters live in this process, so two Railway instances each
 * allow the full quota and a restart clears everything. That is an accepted
 * limitation at this size and is recorded in the risk register; the moment
 * this runs on more than one instance the store below wants to move to Redis
 * or Postgres, which is why the counting is kept behind a single interface.
 *
 * Deliberately written rather than pulled in: it is forty lines, and a
 * dependency in the request path of a payments system is a supply-chain
 * decision, not a convenience.
 */

type Window = { count: number; resetAt: number }

const buckets = new Map<string, Window>()

/**
 * Sweeps expired windows so the map cannot grow without bound - one entry per
 * user per limiter would otherwise accumulate for the life of the process.
 * unref() so this timer never holds the process open on shutdown.
 */
const SWEEP_INTERVAL_MS = 60_000
setInterval(() => {
  const now = Date.now()
  for (const [key, window] of buckets) {
    if (window.resetAt <= now) buckets.delete(key)
  }
}, SWEEP_INTERVAL_MS).unref()

export type RateLimitOptions = {
  /** Requests allowed inside one window. */
  limit: number
  windowMs: number
  /** Distinguishes one limiter's counters from another's. */
  name: string
  message?: string
}

/**
 * The identity being limited.
 *
 * The authenticated user comes first: it is the only identifier that cannot be
 * shared by an entire salon sitting behind one NAT, where limiting by IP would
 * mean the busiest branch throttles itself. Unauthenticated requests fall back
 * to the socket address.
 */
function identify(req: Request): string {
  return req.ctx?.userId ?? req.ip ?? 'unknown'
}

export function rateLimit(options: RateLimitOptions) {
  const { limit, windowMs, name } = options

  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${name}:${identify(req)}`
    const now = Date.now()

    let window = buckets.get(key)
    if (!window || window.resetAt <= now) {
      window = { count: 0, resetAt: now + windowMs }
      buckets.set(key, window)
    }

    window.count += 1

    const remaining = Math.max(limit - window.count, 0)
    const resetSeconds = Math.ceil((window.resetAt - now) / 1000)

    // Standard headers, so a well-behaved client can back off before it is cut
    // off rather than discovering the limit by hitting it.
    res.setHeader('RateLimit-Limit', String(limit))
    res.setHeader('RateLimit-Remaining', String(remaining))
    res.setHeader('RateLimit-Reset', String(resetSeconds))

    if (window.count > limit) {
      res.setHeader('Retry-After', String(resetSeconds))
      throw new AppError(
        'RATE_LIMITED',
        options.message
          ?? 'Too many requests. Wait a moment and try again.',
        { retryAfterSeconds: resetSeconds },
      )
    }

    next()
  }
}

/**
 * The general ceiling for an authenticated session.
 *
 * Generous on purpose. A receptionist on the billing screen fires a quote on
 * every basket change, so this has to sit well above real use and only catch
 * something that is clearly not a person.
 */
export const apiRateLimit = rateLimit({
  name: 'api',
  limit: 600,
  windowMs: 60_000,
})

/**
 * Anything that spends money, sends a message, or costs real compute.
 *
 * A bill is a deliberate act at a counter; nobody rings up two hundred in a
 * minute. Report exports and campaign sends are here for cost rather than
 * abuse - each one is a pile of queries or a pile of Meta calls.
 */
export const sensitiveRateLimit = rateLimit({
  name: 'sensitive',
  limit: 60,
  windowMs: 60_000,
  message: 'That is a lot of requests in a short time. Wait a moment and try again.',
})

/**
 * The unauthenticated surface: Meta's delivery webhook and the health check.
 *
 * Limited by IP, because there is no user yet. Meta batches its callbacks, so
 * this is set well above their real delivery rate.
 */
export const publicRateLimit = rateLimit({
  name: 'public',
  limit: 120,
  windowMs: 60_000,
})

/** Test seam - counters are process-wide and would leak between cases. */
export function resetRateLimits() {
  buckets.clear()
}
