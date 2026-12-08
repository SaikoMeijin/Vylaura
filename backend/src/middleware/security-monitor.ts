import type { NextFunction, Request, Response } from 'express'
import { logger } from '../lib/logger.js'

/**
 * DETECTION. Notices the shapes an attack makes, and says so once.
 *
 * WHY THIS EXISTS AT ALL. Until now nothing in this system would have noticed
 * an intrusion. Rate limiting refuses individual requests but says nothing to
 * anybody; the audit log records what succeeded and is silent about what was
 * tried and refused. A breach could have run for weeks and the first sign of it
 * would have been a customer asking why they were getting strange messages.
 *
 * That gap has a deadline attached. Rule 7 of the DPDP Rules 2025 requires a
 * detailed report to the Data Protection Board within 72 hours of becoming
 * AWARE of a personal data breach, and the clock runs continuously. An
 * organisation with no detection cannot reliably start that clock, because it
 * does not become aware. See docs/data-protection.md.
 *
 * WHAT THIS IS NOT. It is not an intrusion prevention system, it does not
 * block anything, and it does not page anyone. It writes a structured log line
 * that a log drain can alert on. Turning those lines into an actual alert is a
 * configuration step outside this codebase, and until somebody does it these
 * lines are only useful after the fact. That is stated plainly rather than
 * dressed up: see docs/runbooks.md, Runbook 4.
 *
 * WHAT IT DELIBERATELY DOES NOT RECORD. No tokens, no headers, no request
 * bodies, no customer data. A detection log that copies the data it is
 * protecting is a second breach waiting to happen. Alerts carry a count, a
 * window, and the coarsest identifier that still lets somebody investigate.
 */

/** One counter per identity per signal, in a fixed window. */
type Window = { count: number; resetAt: number; alerted: boolean }

const windows = new Map<string, Window>()

/**
 * Same sweep as the rate limiter, for the same reason: one entry per identity
 * per signal would otherwise accumulate for the life of the process.
 * unref() so it never holds the process open on shutdown.
 */
const SWEEP_INTERVAL_MS = 60_000
setInterval(() => {
  const now = Date.now()
  for (const [key, window] of windows) {
    if (window.resetAt <= now) windows.delete(key)
  }
}, SWEEP_INTERVAL_MS).unref()

export type SecuritySignal =
  /** A token was missing, malformed, expired, or named nobody with a row. */
  | 'auth_failure'
  /** Authenticated, and reaching for something their role does not allow. */
  | 'forbidden'
  /** Hitting the ceiling repeatedly, which a human at a counter does not do. */
  | 'rate_limited'
  /** Personal data leaving in bulk, as a file. */
  | 'bulk_export'

type Threshold = { limit: number; windowMs: number; note: string }

/**
 * How much of each signal is normal.
 *
 * These are OPERATIONAL thresholds chosen to sit above real use, not legal or
 * industry figures, and they are guesses until somebody has watched real
 * traffic for a week. Too low and the alerts get ignored, which is the usual
 * way monitoring fails. Tune them; do not treat them as authoritative.
 */
const THRESHOLDS: Record<SecuritySignal, Threshold> = {
  auth_failure: {
    limit: 10,
    windowMs: 5 * 60_000,
    note: 'repeated rejected tokens from one source',
  },
  forbidden: {
    /*
     * Lower than the others on purpose. An ordinary user does not stumble into
     * 403s: the frontend only shows them what their role can reach, so a run of
     * these means somebody is calling the API directly and trying doors.
     */
    limit: 5,
    windowMs: 5 * 60_000,
    note: 'an account probing beyond its role',
  },
  rate_limited: {
    limit: 20,
    windowMs: 5 * 60_000,
    note: 'sustained automated traffic',
  },
  bulk_export: {
    /*
     * An owner pulling the month's reports might take a handful. Ten files in
     * ten minutes is somebody taking everything, which is what exfiltration
     * looks like from the inside.
     */
    limit: 10,
    windowMs: 10 * 60_000,
    note: 'a lot of personal data leaving as files',
  },
}

/**
 * The coarsest identifier that still allows investigation.
 *
 * The user id for an authenticated caller, because that is the account to
 * suspend. The IP only when there is no user yet, which is exactly the
 * unauthenticated case where it is the only thing there is.
 */
function identify(req: Request): { key: string; kind: 'user' | 'ip'; value: string } {
  const userId = req.ctx?.userId
  if (userId) return { key: `u:${userId}`, kind: 'user', value: userId }
  return { key: `i:${req.ip ?? 'unknown'}`, kind: 'ip', value: req.ip ?? 'unknown' }
}

/**
 * Counts one occurrence and alerts if this window has just crossed the line.
 *
 * Alerts ONCE per window. Without that, a script running flat out turns a
 * signal into ten thousand identical lines, which buries the one that mattered
 * and costs money at the log drain.
 *
 * NEVER THROWS. This sits in the response path of a payments system, and a
 * counter failing must never be the reason a bill is refused.
 */
export function recordSignal(req: Request, signal: SecuritySignal): void {
  try {
    const threshold = THRESHOLDS[signal]
    const who = identify(req)
    const key = `${signal}:${who.key}`
    const now = Date.now()

    let window = windows.get(key)
    if (!window || window.resetAt <= now) {
      window = { count: 0, resetAt: now + threshold.windowMs, alerted: false }
      windows.set(key, window)
    }

    window.count += 1
    if (window.count < threshold.limit || window.alerted) return
    window.alerted = true

    logger.warn(
      {
        security: signal,
        count: window.count,
        windowMinutes: Math.round(threshold.windowMs / 60_000),
        [who.kind]: who.value,
        franchiseId: req.ctx?.franchiseId ?? null,
        role: req.ctx?.role ?? null,
        path: req.path,
        method: req.method,
        note: threshold.note,
      },
      `SECURITY: ${signal}`,
    )
  } catch {
    // Detection failing silently is bad. Detection taking down billing is
    // worse. If the counter itself breaks, the request continues.
  }
}

/**
 * Watches every response and counts the ones that mean something.
 *
 * Mounted BEFORE `authenticate`, so it sees the 401s that never reach a route.
 * The listener is on `finish` rather than inline, because the status is not
 * decided until the handler and the error handler have both run - reading it
 * any earlier gives the wrong answer.
 */
export function securityMonitor(req: Request, res: Response, next: NextFunction) {
  res.on('finish', () => {
    switch (res.statusCode) {
      case 401: recordSignal(req, 'auth_failure'); break
      case 403: recordSignal(req, 'forbidden'); break
      case 429: recordSignal(req, 'rate_limited'); break
      default: break
    }
  })
  next()
}

/** Test seam - counters are process-wide and would leak between cases. */
export function resetSecurityMonitor() {
  windows.clear()
}

/** Exposed so the thresholds can be asserted rather than restated in a test. */
export const __testing = { THRESHOLDS }
