import type { Job, PgBoss } from 'pg-boss'
import { logger } from '../lib/logger.js'
import { POLL_SECONDS, QUEUE, SALON_TZ, startJobs, stopJobs } from './queue.js'
import {
  calculateLeaderboard, expireMemberships, generateMonthlyReports, lowStockAlert,
  recategoriseCustomers,
} from './handlers.js'
import { runNightlyBackup } from './backup.js'
import { runRetention } from './retention.js'
import { runCampaign, sendBillMessage } from '../modules/whatsapp/whatsapp.service.js'
import { isConfigured as whatsappConfigured } from '../modules/whatsapp/whatsapp.client.js'
import { isConfigured as googleConfigured } from '../modules/reviews/google.client.js'
import { generateReply, pendingDrafts, pollAllBranches } from '../modules/reviews/reviews.service.js'
import { enqueue } from './queue.js'

/**
 * Wires the background jobs.
 *
 * EVERY schedule is expressed in Asia/Kolkata. A cron of "0 2 * * *" in UTC
 * fires at 7:30 AM in the salon - during opening hours, with a receptionist
 * mid-bill - and the monthly rollup would run on the 1st at 5:30 AM local,
 * having already missed part of the month it was meant to close.
 */

/** Handlers receive an array of jobs; these are all one-at-a-time. */
function single<T extends object>(fn: (data: T) => Promise<unknown>) {
  return async (jobs: Job<T>[]) => {
    for (const job of jobs) {
      await fn(job.data)
    }
  }
}

/**
 * Every worker polls at the SAME interval, and it is never left to default.
 *
 * pg-boss takes this per worker, not on the constructor, so a queue registered
 * without it silently falls back to every 2 seconds - which is the whole
 * reason an idle salon was spending ~200 MB of egress a day. Passing one
 * shared object makes forgetting impossible to do quietly.
 */
const WORK_OPTIONS = { pollingIntervalSeconds: POLL_SECONDS } as const

export async function registerJobs(): Promise<PgBoss> {
  const boss = await startJobs()

  // ---- scheduled -----------------------------------------------------

  await boss.work(QUEUE.RECATEGORISE_CUSTOMERS, WORK_OPTIONS, single(async () => {
    await recategoriseCustomers()
  }))
  await boss.schedule(QUEUE.RECATEGORISE_CUSTOMERS, '0 2 * * *', {}, { tz: SALON_TZ })

  await boss.work(QUEUE.EXPIRE_MEMBERSHIPS, WORK_OPTIONS, single(async () => {
    await expireMemberships()
  }))
  await boss.schedule(QUEUE.EXPIRE_MEMBERSHIPS, '15 2 * * *', {}, { tz: SALON_TZ })

  // 1st of the month, 01:00 local - after the month has genuinely closed.
  await boss.work(QUEUE.CALCULATE_LEADERBOARD, WORK_OPTIONS, single<{ year?: number; month?: number }>(async (data) => {
    await calculateLeaderboard(
      data.year && data.month ? { year: data.year, month: data.month } : undefined,
    )
  }))
  await boss.schedule(QUEUE.CALCULATE_LEADERBOARD, '0 1 1 * *', {}, { tz: SALON_TZ })

  await boss.work(QUEUE.GENERATE_MONTHLY_REPORTS, WORK_OPTIONS, single<{ year?: number; month?: number }>(async (data) => {
    await generateMonthlyReports(
      data.year && data.month ? { year: data.year, month: data.month } : undefined,
    )
  }))
  await boss.schedule(QUEUE.GENERATE_MONTHLY_REPORTS, '30 1 1 * *', {}, { tz: SALON_TZ })

  /*
   * NIGHTLY BACKUP.
   *
   * backup.ts has existed since the beginning and was never wired to the
   * queue, so it had never run once. A backup nobody scheduled is not a
   * backup - it is a file of code that makes everyone believe there is one.
   *
   * 03:00 salon time: after the re-categorisation and membership expiry above
   * have settled, and long before anyone opens. It throws when the upload
   * fails, so pg-boss retries and a silent failure becomes a visible one.
   */
  await boss.work(QUEUE.NIGHTLY_BACKUP, WORK_OPTIONS, single(async () => {
    await runNightlyBackup()
  }))
  await boss.schedule(QUEUE.NIGHTLY_BACKUP, '0 3 * * *', {}, { tz: SALON_TZ })

  /*
   * RETENTION.
   *
   * Scheduled, but INERT until somebody sets a period. With
   * RETENTION_CUSTOMER_INACTIVE_MONTHS unset this wakes up, logs that retention
   * is switched off, and does nothing - which is the right behaviour, because
   * there is no defensible period to ship as a default and erasure cannot be
   * undone. Even once a period is set it only reports until
   * RETENTION_ENFORCE=true. See docs/runbooks.md, Runbook 2.
   *
   * 04:00 salon time, after the backup at 03:00 has finished. That order is
   * deliberate: the night's backup is taken BEFORE anything is erased, so a
   * retention run that turns out to have been misconfigured is recoverable from
   * that morning's file.
   */
  await boss.work(QUEUE.APPLY_RETENTION, WORK_OPTIONS, single(async () => {
    await runRetention()
  }))
  await boss.schedule(QUEUE.APPLY_RETENTION, '0 4 * * *', {}, { tz: SALON_TZ })

  // ---- event driven --------------------------------------------------

  await boss.work(QUEUE.LOW_STOCK_ALERT, WORK_OPTIONS, single<{ branchId?: string }>(async (data) => {
    await lowStockAlert(data)
  }))
  // Also swept nightly, so a product that crossed its threshold through a
  // sale rather than a stock edit is still caught.
  await boss.schedule(QUEUE.LOW_STOCK_ALERT, '30 20 * * *', {}, { tz: SALON_TZ })

  // ---- external integrations ------------------------------------------
  /*
   * NOT REGISTERED UNTIL THE CREDENTIALS EXIST.
   *
   * These were registered unconditionally and short-circuited into a logged
   * no-op inside the handler, which meant four workers polling the database
   * all day to discover there was nothing they could do anyway. A worker that
   * cannot act is pure cost.
   *
   * Registration is gated on the same `isConfigured()` the clients themselves
   * use, so there is ONE answer to "is WhatsApp switched on" rather than two
   * that can disagree. Setting the environment variables and restarting brings
   * them back with no code change - which is why the queues are still created
   * in queue.ts, and why billing still checks before enqueuing.
   */
  const whatsapp = whatsappConfigured()
  const google = googleConfigured()

  if (whatsapp) {
    await boss.work(QUEUE.POST_BILLING_WHATSAPP, WORK_OPTIONS, single<{ invoiceId: string }>(async (data) => {
      const result = await sendBillMessage(data.invoiceId)
      logger.info({ invoiceId: data.invoiceId, ...result }, 'post-billing WhatsApp')
    }))

    // The long expiry lives on the queue definition in queue.ts - a campaign
    // can be thousands of sequential Meta calls and must not be reaped
    // mid-send.
    await boss.work(QUEUE.SEND_CAMPAIGN, WORK_OPTIONS, single<{ campaignId: string }>(async (data) => {
      const result = await runCampaign(data.campaignId)
      logger.info({ campaignId: data.campaignId, ...result }, 'campaign job')
    }))
  }

  if (google) {
    await boss.work(QUEUE.POLL_GOOGLE_REVIEWS, WORK_OPTIONS, single(async () => {
      const result = await pollAllBranches()
      // Fan out one drafting job per review that still needs one.
      for (const r of await pendingDrafts()) {
        await enqueue(QUEUE.GENERATE_REVIEW_REPLY, { reviewId: r.id })
      }
      logger.info(result, 'google reviews polled')
    }))
    // Hourly, not every 15 minutes: the Business Profile API quota is a few
    // hundred calls a day, and 25 branches x 96 polls would exhaust it.
    await boss.schedule(QUEUE.POLL_GOOGLE_REVIEWS, '5 * * * *', {}, { tz: SALON_TZ })

    await boss.work(QUEUE.GENERATE_REVIEW_REPLY, WORK_OPTIONS, single<{ reviewId: string }>(async (data) => {
      const result = await generateReply(data.reviewId)
      logger.info({ reviewId: data.reviewId, ...result }, 'review reply drafted')
    }))
  } else {
    /*
     * REMOVE the cron entry, do not merely stop working it.
     *
     * A schedule lives in `pgboss.schedule` and survives a restart. Left
     * behind while nothing works the queue, the cron worker would go on
     * creating an hourly job forever and none would ever be fetched - a table
     * that grows for the lifetime of the deployment. Unscheduling is
     * idempotent and harmless when there was never a row.
     */
    await boss.unschedule(QUEUE.POLL_GOOGLE_REVIEWS).catch(() => {})
  }

  // Said out loud at boot, because "why did no WhatsApp go out" is otherwise
  // answered by silence.
  if (!whatsapp || !google) {
    logger.info(
      { whatsapp, google },
      'integration workers not registered - credentials absent, queues idle',
    )
  }

  logger.info(
    { queues: Object.values(QUEUE).length, tz: SALON_TZ },
    'background jobs registered',
  )
  return boss
}

export { QUEUE, stopJobs }
export { enqueue } from './queue.js'
