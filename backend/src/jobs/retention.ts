import { isNull } from 'drizzle-orm'
import { db } from '../db/client.js'
import { franchise } from '../db/schema/index.js'
import { env } from '../config/env.js'
import { logger } from '../lib/logger.js'
import type { Ctx } from '../lib/context.js'
import { recordSystem } from '../modules/audit/audit.repo.js'
import { anonymise, dueForErasure } from '../modules/customer/customer.repo.js'

/**
 * RETENTION. Erases the identity of customers nobody has seen for a long time.
 *
 * THREE THINGS ABOUT THIS JOB ARE DELIBERATE AND SHOULD NOT BE "FIXED":
 *
 * 1. It is INERT until configured. `RETENTION_CUSTOMER_INACTIVE_MONTHS` has no
 *    default, so out of the box this job runs, finds no period, logs that it is
 *    switched off, and stops. There is no defensible number to ship: the right
 *    period depends on how long the business must keep books of account, what
 *    customers were told when their details were taken, and advice this
 *    codebase is not qualified to give. A guessed default would erase real
 *    records on a schedule nobody chose.
 *
 * 2. It REPORTS before it acts. Even with a period set, nothing is erased until
 *    `RETENTION_ENFORCE=true`. The first run after choosing a period tells you
 *    how many customers it is about to erase. Erasure is irreversible, so the
 *    order matters.
 *
 * 3. It is CAPPED per run. A wrong period cannot take out the whole customer
 *    base overnight; it takes out `RETENTION_MAX_PER_RUN`, which is small
 *    enough to spot in the audit log and stop.
 *
 * What it does NOT do: delete anything. See `anonymise()` in customer.repo.ts.
 * Invoices, their line items, commission and every report built on them are
 * untouched. What goes is the link to a person.
 */

export type RetentionResult = {
  configured: boolean
  enforced: boolean
  months: number | null
  /** Identities that would be, or were, erased. */
  due: number
  erased: number
  franchises: number
}

/**
 * A franchise-wide context for a job that has no request and no user.
 *
 * `branchId` is null and the role is `super_owner` because retention is a
 * franchise-level act, not a branch one - customers are franchise-level and
 * always have been. `userId` is the franchise id purely to satisfy the type;
 * nothing reads it, because the audit entries this job writes go through
 * `recordSystem()`, which records a null actor rather than pretending a person
 * did this.
 */
function jobCtx(franchiseId: string): Ctx {
  return {
    franchiseId,
    branchId: null,
    role: 'super_owner',
    userId: franchiseId,
    email: 'system:retention',
    staffId: null,
  }
}

/**
 * The three settings, read from the environment unless a caller overrides them.
 *
 * The override exists so the behaviour can be tested at every combination
 * without a test having to mutate process-wide configuration. Production never
 * passes it: the scheduled job calls `runRetention()` with no arguments.
 */
export type RetentionOptions = {
  months?: number | undefined
  enforce: boolean
  maxPerRun: number
}

function configuredOptions(): RetentionOptions {
  return {
    months: env.RETENTION_CUSTOMER_INACTIVE_MONTHS,
    enforce: env.RETENTION_ENFORCE,
    maxPerRun: env.RETENTION_MAX_PER_RUN,
  }
}

export async function runRetention(
  now = new Date(),
  options: RetentionOptions = configuredOptions(),
): Promise<RetentionResult> {
  const months = options.months
  const enforced = options.enforce

  if (!months) {
    logger.info(
      { configured: false },
      'retention is not configured; no customer data was examined or changed',
    )
    return {
      configured: false, enforced: false, months: null, due: 0, erased: 0, franchises: 0,
    }
  }

  /*
   * Franchise by franchise, never in one sweep across the table.
   *
   * Every query goes through the same ctx-scoped repo functions a request would
   * use, so the tenant filter this codebase depends on applies here too. A job
   * running as a privileged sweep is exactly where that boundary gets quietly
   * dropped, and this is the single most destructive operation in the system.
   */
  const franchises = await db
    .select({ id: franchise.id, name: franchise.name })
    .from(franchise)
    .where(isNull(franchise.deletedAt))

  let due = 0
  let erased = 0

  for (const f of franchises) {
    const ctx = jobCtx(f.id)
    const candidates = await dueForErasure(ctx, months, options.maxPerRun, now)
    due += candidates.length
    if (candidates.length === 0) continue

    if (!enforced) {
      logger.warn(
        { franchise: f.name, due: candidates.length, months },
        'retention would erase these customers; set RETENTION_ENFORCE=true to act',
      )
      continue
    }

    let erasedHere = 0
    for (const candidate of candidates) {
      const row = await anonymise(ctx, candidate.id, now)
      if (!row) continue
      erased += 1
      erasedHere += 1

      /*
       * One entry per erasure, so afterwards it is possible to prove which
       * records were erased, when, and under what period - without the entry
       * itself holding the personal data that was just erased. The id is
       * enough: it still points at the row, and the row no longer says who it
       * was.
       */
      await recordSystem(f.id, {
        job: 'retention',
        action: 'customer.anonymised',
        entity: 'customer',
        entityId: candidate.id,
        details: {
          reason: 'retention',
          inactiveMonths: months,
          lastActivityAt: (candidate.lastVisitAt ?? candidate.createdAt).toISOString(),
        },
      })
    }

    await recordSystem(f.id, {
      job: 'retention',
      action: 'retention.run',
      entity: 'customer',
      details: { inactiveMonths: months, examined: candidates.length, erased: erasedHere },
    })
  }

  logger.info(
    { months, enforced, due, erased, franchises: franchises.length },
    enforced ? 'retention run complete' : 'retention dry run complete; nothing was changed',
  )

  return {
    configured: true,
    enforced,
    months,
    due,
    erased,
    franchises: franchises.length,
  }
}

/**
 * Erasure on request, for a single customer, initiated by a person.
 *
 * Separate from the scheduled job on purpose: this one is not gated on
 * `RETENTION_ENFORCE`, because it is a deliberate act with a decision behind
 * it, not an automated sweep that might be running on a wrong period. It is
 * still capped to the caller's own franchise by `anonymise()`.
 *
 * Returns null when the customer is not in the caller's franchise or has
 * already been erased. The caller cannot distinguish those, which is correct.
 */
export async function eraseCustomer(
  ctx: Ctx,
  customerId: string,
  reason: string,
  now = new Date(),
) {
  const row = await anonymise(ctx, customerId, now)
  if (!row) return null

  await recordSystem(ctx.franchiseId, {
    job: 'request',
    action: 'customer.anonymised',
    entity: 'customer',
    entityId: customerId,
    details: { reason, requestedBy: ctx.email, role: ctx.role },
  })

  return row
}
