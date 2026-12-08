import { and, desc, eq, gte, lt } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { auditLog } from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'

export type AuditAction =
  // access and privilege
  | 'user.invited' | 'user.updated' | 'user.revoked'
  | 'branch.created' | 'branch.updated'
  /**
   * A branch is ARCHIVED, never deleted. It carries every invoice ever
   * raised at that location, so there is no code path that removes one.
   */
  | 'branch.archived' | 'branch.restored'
  // money
  | 'invoice.created' | 'invoice.voided'
  | 'service.created' | 'service.updated' | 'service.deleted'
  | 'combo.created' | 'combo.updated' | 'combo.deleted'
  | 'discount_rule.created' | 'discount_rule.updated' | 'discount_rule.deleted'
  | 'membership_plan.updated' | 'membership_plan.withdrawn'
  | 'membership.sold' | 'membership.cancelled'
  | 'staff.created' | 'staff.updated' | 'staff.removed'
  /**
   * A record about a PERSON, written by somebody else, and the kind of row
   * that gets quietly corrected after a dispute about hours or pay. Who
   * marked it and when is the whole answer to such a dispute.
   */
  | 'attendance.marked' | 'attendance.cleared'
  // stock
  | 'inventory.purchase' | 'inventory.min_stock' | 'product.created'
  | 'product.updated' | 'product.deleted'
  // outbound
  | 'campaign.started' | 'review.replied' | 'review.skipped'
  // data access worth recording
  | 'report.exported'
  /**
   * A Super Owner accepting the Terms on behalf of the salon. The acceptance
   * row is the evidence; this is the trail entry that sits alongside every
   * other decision, so the action is visible where an operator looks for it.
   */
  | 'terms.accepted'
  // platform administration, by Vylaura's own staff
  | 'franchise.provisioned' | 'franchise.updated'
  | 'franchise.suspended' | 'franchise.reactivated'
  /**
   * The WhatsApp marketing allowance. A commercial decision with a cost
   * attached, and only a platform administrator may make it - so it is
   * recorded against the salon, naming who granted it, and both sides can see
   * it when a bill is queried.
   */
  | 'branch.whatsapp_quota.updated'
  /**
   * A customer record coming into being, and a CORRECTION to it - a data
   * principal right in its own right. The entry names which fields changed,
   * never their old or new values: the trail must not become a second copy of
   * the personal data it is accounting for.
   */
  | 'customer.created' | 'customer.corrected'
  // retention, erasure and data principal rights
  | 'customer.anonymised' | 'retention.run'
  | 'customer.exported' | 'customer.erasure_requested'
  | 'customer.marketing_opt_out' | 'customer.marketing_opt_in'

export type AuditEntry = {
  action: AuditAction
  entity: string
  entityId?: string | null
  branchId?: string | null
  details?: Record<string, unknown>
  ip?: string | null
}

/**
 * Writes one audit entry.
 *
 * NEVER THROWS. An audit write failing must not fail the action it is
 * recording - a receptionist with a customer in front of them should not see a
 * bill rejected because a log insert timed out. A dropped entry is logged and
 * is a monitoring problem; a failed bill is a business one.
 *
 * That trade is the reason this is not the only control: the invoice, the
 * membership and the user row all record their own state, and this is the
 * narrative around them rather than the source of truth.
 */
export async function record(ctx: Ctx, entry: AuditEntry): Promise<void> {
  try {
    await db.insert(auditLog).values({
      franchiseId: ctx.franchiseId,
      branchId: entry.branchId ?? ctx.branchId ?? null,
      actorId: ctx.userId,
      actorEmail: ctx.email,
      actorRole: ctx.role,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId ?? null,
      details: entry.details ?? null,
      ip: entry.ip ?? null,
    })
  } catch {
    // Imported lazily to keep this module free of a logger cycle in tests.
    const { logger } = await import('../../lib/logger.js')
    logger.error({ action: entry.action, entity: entry.entity }, 'audit entry not written')
  }
}

/**
 * The same entry, written by a background job rather than a person.
 *
 * `actorId` is null and the actor reads as "system", which is why that column
 * is nullable. A job has no request, no IP and no user, and inventing one -
 * attributing an automated erasure to whichever Super Owner happened to be on
 * the account - would make the trail actively misleading at the exact moment
 * somebody is trying to work out what happened.
 *
 * Never throws, for the same reason record() does not.
 */
export async function recordSystem(
  franchiseId: string,
  entry: AuditEntry & {
    job: string
    /**
     * Only for a PERSON acting outside a salon's own login - a Vylaura
     * administrator in the platform area, whose address is the one thing that
     * can tie an appointment back to a machine. A background job has none and
     * passes nothing.
     */
    ip?: string | null
  },
): Promise<void> {
  try {
    await db.insert(auditLog).values({
      franchiseId,
      branchId: entry.branchId ?? null,
      actorId: null,
      actorEmail: `system:${entry.job}`,
      actorRole: 'system',
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId ?? null,
      details: entry.details ?? null,
      ip: entry.ip ?? null,
    })
  } catch {
    // Imported lazily to keep this module free of a logger cycle in tests.
    const { logger } = await import('../../lib/logger.js')
    logger.error({ action: entry.action, job: entry.job }, 'audit entry not written')
  }
}

/** The trail for one franchise, newest first. Read by an Owner or above. */
export async function list(ctx: Ctx, filters: {
  action?: string
  entityId?: string
  from?: Date
  to?: Date
  limit?: number
}) {
  return db
    .select()
    .from(auditLog)
    .where(and(
      eq(auditLog.franchiseId, ctx.franchiseId),
      // An Owner sees their own branch's trail plus franchise-wide entries;
      // a Super Owner sees everything.
      ctx.branchId ? eq(auditLog.branchId, ctx.branchId) : undefined,
      filters.action ? eq(auditLog.action, filters.action) : undefined,
      filters.entityId ? eq(auditLog.entityId, filters.entityId) : undefined,
      filters.from ? gte(auditLog.createdAt, filters.from) : undefined,
      filters.to ? lt(auditLog.createdAt, filters.to) : undefined,
    ))
    .orderBy(desc(auditLog.createdAt))
    .limit(Math.min(filters.limit ?? 100, 500))
}
