import { PgBoss } from 'pg-boss'
import type { SendOptions } from 'pg-boss'
import { env } from '../config/env.js'
import { logger } from '../lib/logger.js'

/**
 * Background jobs run on pg-boss, which uses Postgres as the queue.
 *
 * Why not Redis: the job load here is a few thousand a day, three orders of
 * magnitude below where pg-boss strains, and it removes an entire service,
 * bill, and set of credentials. It also buys the one property that actually
 * matters for billing - a job can be enqueued INSIDE the same transaction as
 * the invoice, so it is impossible to commit a bill without queueing its
 * WhatsApp message, or to queue a message for a bill that rolled back. Redis
 * cannot give you that.
 *
 * Uses DIRECT_URL (session pooler), not the transaction pooler: pg-boss holds
 * long-lived connections and takes advisory locks for maintenance, neither of
 * which survives a connection being handed back after every statement.
 */
let boss: PgBoss | null = null

export const QUEUE = {
  /** After an invoice: send the bill + Google review link. */
  POST_BILLING_WHATSAPP: 'post-billing-whatsapp',
  /** Hourly: pull new Google reviews for every branch. */
  POLL_GOOGLE_REVIEWS: 'poll-google-reviews',
  /** Per review: draft a reply; auto-send if positive, hold if not. */
  GENERATE_REVIEW_REPLY: 'generate-review-reply',
  /** Nightly: recompute customer category and lapsed flag. */
  RECATEGORISE_CUSTOMERS: 'recategorise-customers',
  /** Nightly: flip memberships whose end date has passed. */
  EXPIRE_MEMBERSHIPS: 'expire-memberships',
  /** Monthly: freeze the previous month's staff_performance rollup. */
  CALCULATE_LEADERBOARD: 'calculate-leaderboard',
  /** After stock moves: notify owners of anything at or below its minimum. */
  LOW_STOCK_ALERT: 'low-stock-alert',
  /** Dispatches one promotional campaign off the request. */
  SEND_CAMPAIGN: 'send-campaign',
  /** Monthly: precompute the reports so exports are instant. */
  GENERATE_MONTHLY_REPORTS: 'generate-monthly-reports',
  /** Nightly: logical backup of every application table. */
  NIGHTLY_BACKUP: 'nightly-backup',
  /** Nightly: erase identities past the retention period. INERT until configured. */
  APPLY_RETENTION: 'apply-retention',
} as const

export type QueueName = (typeof QUEUE)[keyof typeof QUEUE]

/** Every schedule is expressed in salon time, never UTC. */
export const SALON_TZ = 'Asia/Kolkata'

export function getBoss(): PgBoss {
  if (!boss) throw new Error('Job queue not started - call startJobs() first')
  return boss
}

/** Safe to call before the queue is running; returns null instead of throwing. */
export function tryGetBoss(): PgBoss | null {
  return boss
}

/**
 * HOW OFTEN THE QUEUE ASKS THE DATABASE IF THERE IS ANYTHING TO DO.
 *
 * This is the single biggest driver of Supabase egress in this product, and it
 * has nothing to do with how busy the salon is. pg-boss defaults to polling
 * every 2 SECONDS per worker; with eleven workers that is ~475,000 queries a
 * day, ~166 MB of egress, to run a handful of jobs. One salon was burning
 * ~200 MB a day almost entirely on this.
 *
 * Nothing here needs second-level pickup. The slowest consequence of a 60
 * second poll is a WhatsApp bill arriving a minute later than it might have,
 * which nobody can perceive. Anything that genuinely needs to be immediate
 * should be done in the request, not queued.
 *
 * The other three timers below are pg-boss's own housekeeping and default to
 * 60s, 60s and 5s respectively. The cron pair is capped at 45 seconds by
 * pg-boss itself, so 45 is as slow as they are allowed to be.
 */
/**
 * Exported because pg-boss takes it PER WORKER, not on the constructor - so
 * every `boss.work()` call has to pass it and one shared constant is what
 * stops a new queue quietly defaulting back to 2 seconds.
 */
export const POLL_SECONDS = 60
const CRON_POLL_SECONDS = 45

export async function createBoss(): Promise<PgBoss> {
  const instance = new PgBoss({
    connectionString: env.DIRECT_URL,
    // Its own schema, so queue tables never mix with application tables.
    schema: 'pgboss',

    // Housekeeping: reaping expired jobs and refreshing queue stats. Neither
    // is time-critical and both were running every minute.
    superviseIntervalSeconds: 300,
    monitorIntervalSeconds: 300,
    // The cron scheduler. Both are capped at 45s by pg-boss; the worker one
    // defaulted to FIVE, which on its own was ~17,000 queries a day to notice
    // that a job scheduled for 2 AM is not due yet.
    cronWorkerIntervalSeconds: CRON_POLL_SECONDS,
    cronMonitorIntervalSeconds: CRON_POLL_SECONDS,

    /*
     * A connection cap, so the queue cannot exhaust the session pooler.
     *
     * Supabase's session pooler allows 15 clients TOTAL. pg-boss holding an
     * unbounded pool is what produced the EMAXCONNSESSION errors that made
     * `drizzle-kit migrate` fail silently while the dev server was running.
     */
    max: 3,
  })

  instance.on('error', (err: unknown) => logger.error({ err }, 'pg-boss error'))
  return instance
}

export async function startJobs(): Promise<PgBoss> {
  if (boss) return boss

  boss = await createBoss()
  await boss.start()

  // v10+ requires queues to exist before sending to or working them.
  for (const name of Object.values(QUEUE)) {
    await boss.createQueue(name, {
      /**
       * How long a job may sit active before pg-boss assumes it died and
       * retries it. The 15-minute default is fine for everything except a
       * campaign, which can be thousands of sequential Meta calls - reaping
       * one mid-send would restart it and re-message everyone already reached.
       */
      expireInSeconds: name === QUEUE.SEND_CAMPAIGN ? 3600 : 900,
      // Keep finished jobs two days. A week was long enough to work out why a
      // WhatsApp message never reached a customer, but it is also a week of
      // rows for maintenance to sweep on every pass, and two days covers the
      // same question for anybody looking the next morning.
      deleteAfterSeconds: 60 * 60 * 24 * 2,
      // Three attempts with backoff. A Meta API blip should not permanently
      // lose someone's bill.
      retryLimit: 3,
      retryDelay: 30,
      retryBackoff: true,
    })
  }

  logger.info('job queue started')
  return boss
}

export async function stopJobs(): Promise<void> {
  if (!boss) return
  // graceful lets an in-flight job finish rather than dying mid-send.
  await boss.stop({ graceful: true, close: true, timeout: 8_000 })
  boss = null
  logger.info('job queue stopped')
}

/**
 * Enqueue without ever breaking the caller.
 *
 * Billing calls this after an invoice commits. A queue hiccup must never turn
 * into a failed bill with a customer standing at the counter - the worst case
 * is one WhatsApp message that does not go out, and that is logged.
 */
export async function enqueue(
  name: QueueName,
  data: object,
  options?: SendOptions,
): Promise<string | null> {
  try {
    const instance = tryGetBoss()
    if (!instance) {
      logger.warn({ queue: name }, 'job queue not running; skipping enqueue')
      return null
    }
    return await instance.send(name, data, options ?? {})
  } catch (err) {
    logger.error({ err, queue: name, data }, 'failed to enqueue job')
    return null
  }
}
