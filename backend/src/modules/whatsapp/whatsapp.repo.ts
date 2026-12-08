import { and, count, desc, eq, gte, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import { db } from '../../db/client.js'
import {
  branch, customer, franchise, invoice, membership, whatsappCampaign, whatsappMessage,
} from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'

/** Everything the post-billing template needs, in one query. */
export async function invoiceForMessage(invoiceId: string) {
  const rows = await db
    .select({
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      totalAmount: invoice.totalAmount,
      status: invoice.status,
      branchId: invoice.branchId,
      branchName: branch.name,
      googleReviewUrl: branch.googleReviewUrl,
      franchiseName: franchise.name,
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
    })
    .from(invoice)
    .innerJoin(branch, eq(branch.id, invoice.branchId))
    .innerJoin(franchise, eq(franchise.id, invoice.franchiseId))
    .leftJoin(customer, eq(customer.id, invoice.customerId))
    .where(eq(invoice.id, invoiceId))
    .limit(1)

  return rows[0] ?? null
}

/** Has this invoice already been messaged? Stops a retry double-charging Meta. */
export async function alreadySentForInvoice(invoiceId: string) {
  const rows = await db
    .select({ id: whatsappMessage.id })
    .from(whatsappMessage)
    .where(and(
      eq(whatsappMessage.invoiceId, invoiceId),
      inArray(whatsappMessage.status, ['sent', 'delivered', 'read']),
    ))
    .limit(1)
  return rows.length > 0
}

// ------------------------------------------------------------- campaigns

export async function findCampaignByKey(branchId: string, key: string) {
  const rows = await db
    .select().from(whatsappCampaign)
    .where(and(
      eq(whatsappCampaign.branchId, branchId),
      eq(whatsappCampaign.idempotencyKey, key),
    ))
    .limit(1)
  return rows[0] ?? null
}

export async function createCampaign(input: {
  franchiseId: string
  branchId: string
  createdBy: string
  message: string
  templateName: string
  audience: {
    category?: string; isActive?: boolean; customerIds?: string[]; recentlyLapsed?: boolean
  }
  total: number
  estimatedCost: string
  idempotencyKey: string | null
}) {
  const [row] = await db.insert(whatsappCampaign).values(input).returning()
  return row!
}

export async function findCampaign(ctx: Ctx, id: string) {
  const rows = await db
    .select().from(whatsappCampaign)
    .where(and(
      eq(whatsappCampaign.id, id),
      eq(whatsappCampaign.franchiseId, ctx.franchiseId),
    ))
    .limit(1)

  const found = rows[0]
  if (!found) return null
  // An Owner may only poll their own branch's campaigns.
  if (ctx.role !== 'super_owner' && found.branchId !== ctx.branchId) return null
  return found
}

/** Loaded by the worker, which has no Ctx. */
export async function loadCampaignForWorker(id: string) {
  const rows = await db.select().from(whatsappCampaign)
    .where(eq(whatsappCampaign.id, id)).limit(1)
  return rows[0] ?? null
}

export async function markCampaignSending(id: string) {
  await db.update(whatsappCampaign)
    .set({ status: 'sending', startedAt: new Date(), updatedAt: new Date() })
    .where(eq(whatsappCampaign.id, id))
}

/** Called as the loop runs, so a poller sees real progress rather than 0 then 200. */
export async function updateCampaignProgress(id: string, sent: number, failed: number) {
  await db.update(whatsappCampaign)
    .set({ sent, failed, updatedAt: new Date() })
    .where(eq(whatsappCampaign.id, id))
}

export async function finishCampaign(id: string, outcome: {
  sent: number; failed: number; estimatedCost: string; error?: string | null
}) {
  await db.update(whatsappCampaign)
    .set({
      status: outcome.error ? 'failed' : 'done',
      sent: outcome.sent,
      failed: outcome.failed,
      estimatedCost: outcome.estimatedCost,
      error: outcome.error ?? null,
      finishedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(whatsappCampaign.id, id))
}

export async function listCampaigns(ctx: Ctx, branchId: string | null, limit = 25) {
  return db
    .select({
      id: whatsappCampaign.id,
      message: whatsappCampaign.message,
      status: whatsappCampaign.status,
      total: whatsappCampaign.total,
      sent: whatsappCampaign.sent,
      failed: whatsappCampaign.failed,
      createdAt: whatsappCampaign.createdAt,
      finishedAt: whatsappCampaign.finishedAt,
    })
    .from(whatsappCampaign)
    .where(and(
      eq(whatsappCampaign.franchiseId, ctx.franchiseId),
      branchId ? eq(whatsappCampaign.branchId, branchId) : undefined,
    ))
    .orderBy(desc(whatsappCampaign.createdAt))
    .limit(limit)
}

export async function logMessage(input: {
  branchId: string
  customerId: string | null
  invoiceId: string | null
  phone: string
  messageType: 'utility' | 'marketing'
  templateName: string | null
  body: string | null
  status: 'queued' | 'sent' | 'failed'
  externalId?: string | null
  errorMessage?: string | null
}) {
  const [row] = await db.insert(whatsappMessage).values({
    ...input,
    sentAt: input.status === 'sent' ? new Date() : null,
  }).returning()
  return row!
}

/** Delivery webhooks arrive with Meta's id, not ours. */
export async function updateStatusByExternalId(
  externalId: string,
  status: 'sent' | 'delivered' | 'read' | 'failed',
  errorMessage?: string,
) {
  const [row] = await db
    .update(whatsappMessage)
    .set({ status, errorMessage: errorMessage ?? null, updatedAt: new Date() })
    .where(eq(whatsappMessage.externalId, externalId))
    .returning({ id: whatsappMessage.id })
  return row ?? null
}

export async function listMessages(ctx: Ctx, branchId: string | null, filters: {
  messageType?: 'utility' | 'marketing'
  page: number
  pageSize: number
}) {
  const where = and(
    branchId ? eq(whatsappMessage.branchId, branchId) : undefined,
    eq(branch.franchiseId, ctx.franchiseId),
    filters.messageType ? eq(whatsappMessage.messageType, filters.messageType) : undefined,
  )

  const [rows, total] = await Promise.all([
    db
      .select({
        id: whatsappMessage.id,
        phone: whatsappMessage.phone,
        customerName: customer.name,
        messageType: whatsappMessage.messageType,
        templateName: whatsappMessage.templateName,
        status: whatsappMessage.status,
        errorMessage: whatsappMessage.errorMessage,
        sentAt: whatsappMessage.sentAt,
        createdAt: whatsappMessage.createdAt,
      })
      .from(whatsappMessage)
      .innerJoin(branch, eq(branch.id, whatsappMessage.branchId))
      .leftJoin(customer, eq(customer.id, whatsappMessage.customerId))
      .where(where)
      .orderBy(desc(whatsappMessage.createdAt))
      .limit(filters.pageSize)
      .offset((filters.page - 1) * filters.pageSize),
    db
      .select({ n: count() })
      .from(whatsappMessage)
      .innerJoin(branch, eq(branch.id, whatsappMessage.branchId))
      .where(where),
  ])

  return { rows, total: Number(total[0]?.n ?? 0) }
}

/**
 * Marketing messages sent from this branch since the start of the salon month.
 *
 * Backs the monthly cap. Utility messages are deliberately excluded - a bill is
 * not promotion, and capping bills would mean a customer not getting their
 * receipt because someone ran a campaign earlier in the month.
 */
export async function marketingSentThisMonth(branchId: string, since: Date) {
  const rows = await db
    .select({ n: count() })
    .from(whatsappMessage)
    .where(and(
      eq(whatsappMessage.branchId, branchId),
      eq(whatsappMessage.messageType, 'marketing'),
      gte(whatsappMessage.createdAt, since),
      inArray(whatsappMessage.status, ['queued', 'sent', 'delivered', 'read']),
    ))
  return Number(rows[0]?.n ?? 0)
}

/**
 * Messages already PROMISED this month by campaigns that have not finished.
 *
 * `marketingSentThisMonth` counts messages that exist. A campaign that has been
 * accepted but not yet sent has none, so two campaigns started a minute apart
 * both saw the full allowance and both passed the cap check. Counting what each
 * unfinished campaign still has to send closes that gap.
 *
 * `excludeCampaignId` lets the worker ask "how much is left for ME" without its
 * own reservation counting against itself.
 */
export async function marketingReservedThisMonth(
  branchId: string,
  since: Date,
  excludeCampaignId?: string,
) {
  const rows = await db
    .select({
      n: sql<number>`coalesce(sum(greatest(${whatsappCampaign.total} - ${whatsappCampaign.sent} - ${whatsappCampaign.failed}, 0)), 0)::int`,
    })
    .from(whatsappCampaign)
    .where(and(
      eq(whatsappCampaign.branchId, branchId),
      inArray(whatsappCampaign.status, ['queued', 'sending']),
      gte(whatsappCampaign.createdAt, since),
      excludeCampaignId ? ne(whatsappCampaign.id, excludeCampaignId) : undefined,
    ))
  return Number(rows[0]?.n ?? 0)
}

/**
 * A membership that ran out in the last seven days and has not been chased.
 *
 * The renewal conversation has a short window: a week after a plan lapses the
 * customer still thinks of themselves as a member, and a month later they do
 * not. This is the list an owner actually wants to work through.
 *
 * `renewal_reminder_sent_at` is what stops the same person being messaged again
 * next week. It is set only after a message genuinely reached them, so a failed
 * send leaves them on the list rather than silently dropping them.
 *
 * THE OUTER COLUMN IS WRITTEN OUT IN FULL. Interpolating `${customer.id}` here
 * renders a bare "id", which inside the subquery resolves against `membership` -
 * it has an `id` of its own - so the test becomes `m.customer_id = m.id`,
 * matches nothing, and reports an empty audience without erroring. That trap is
 * documented at the top of jobs/handlers.ts and has already cost this codebase
 * two silent zeroes.
 */
const RECENTLY_LAPSED = sql`exists (
  select 1 from membership m
   where m.customer_id = "customer"."id"
     and m.end_date < current_date
     and m.end_date >= current_date - 7
     and m.renewal_reminder_sent_at is null
)`

/**
 * Campaign audience, resolved from a segment filter.
 *
 * TWO CONSENT FILTERS, NEITHER OPTIONAL, BOTH ABOVE `customerIds`.
 *
 * Marketing is the only processing in this system that rests on consent rather
 * than on performing the service the customer asked for, so this query is where
 * consent either means something or means nothing.
 *
 * 1. AN OPT-IN IS REQUIRED. Meta's Business Messaging Policy requires the
 *    sender to hold evidence the individual agreed to be messaged, and is
 *    explicit that handing over a phone number at a counter is not that. A
 *    customer with no recorded opt-in is not in any audience.
 * 2. AN OPT-OUT ALWAYS WINS, even over a later opt-in row, because the safe
 *    reading of contradictory consent is the one that sends nothing.
 *
 * Both are applied unconditionally and BEFORE `customerIds`, so hand-picking a
 * customer by name does not get past them - which is the real path by which
 * somebody who never agreed, or who asked to be left alone, gets messaged.
 */
export async function audienceFor(ctx: Ctx, filters: {
  category?: 'new' | 'regular'
  isActive?: boolean
  customerIds?: string[]
  /** Lapsed members not yet chased. See RECENTLY_LAPSED below. */
  recentlyLapsed?: boolean
}) {
  return db
    .select({ id: customer.id, name: customer.name, phone: customer.phone })
    .from(customer)
    .where(and(
      eq(customer.franchiseId, ctx.franchiseId),
      isNull(customer.deletedAt),
      isNotNull(customer.marketingOptInAt),
      isNull(customer.marketingOptOutAt),
      filters.customerIds?.length ? inArray(customer.id, filters.customerIds) : undefined,
      filters.category ? eq(customer.category, filters.category) : undefined,
      filters.isActive === undefined ? undefined : eq(customer.isActive, filters.isActive),
      filters.recentlyLapsed ? RECENTLY_LAPSED : undefined,
    ))
    .orderBy(sql`${customer.lastVisitAt} desc nulls last`)
}

export async function branchForCtx(ctx: Ctx, branchId: string) {
  const rows = await db
    .select({
      id: branch.id,
      name: branch.name,
      settings: branch.settings,
    })
    .from(branch)
    .where(and(
      eq(branch.id, branchId),
      eq(branch.franchiseId, ctx.franchiseId),
      isNull(branch.deletedAt),
    ))
    .limit(1)
  return rows[0] ?? null
}

/**
 * WHOSE MESSAGE A STOP IS ANSWERING.
 *
 * The platform sends every salon's messages from ONE shared WhatsApp number,
 * so the inbound webhook alone cannot say whose customer is speaking. Two ways
 * to find out, in order of certainty:
 *
 * 1. `franchiseOfMessage` - Meta tells us which message was replied to (the
 *    reply's context id). Always present for a "Stop promotions" button, and
 *    for a typed reply the customer swiped to answer. Exact.
 * 2. `franchisesThatMessaged` - a typed STOP with no context. The customer is
 *    answering the one "Vylaura" sender they see; they cannot address a
 *    particular salon behind it, and Meta treats an opt-out as applying to the
 *    number that messaged them. So every salon that has messaged this number
 *    through our sender is stopped.
 *
 * What it must NOT become is "every franchise holding this phone number". The
 * same number can be a customer of a salon that never messaged them, and that
 * salon's opt-in has nothing to do with this reply.
 *
 * Previously this was "the franchise of the most recent outbound message",
 * which named the wrong salon whenever a second salon's receipt arrived
 * between the promotion and the reply.
 */
export async function franchiseOfMessage(externalId: string) {
  const rows = await db
    .select({ franchiseId: branch.franchiseId })
    .from(whatsappMessage)
    .innerJoin(branch, eq(branch.id, whatsappMessage.branchId))
    .where(eq(whatsappMessage.externalId, externalId))
    .limit(1)
  return rows[0]?.franchiseId ?? null
}

export async function franchisesThatMessaged(phone: string) {
  const rows = await db
    .selectDistinct({ franchiseId: branch.franchiseId })
    .from(whatsappMessage)
    .innerJoin(branch, eq(branch.id, whatsappMessage.branchId))
    .where(eq(whatsappMessage.phone, phone))
  return rows.map((r) => r.franchiseId)
}

/**
 * Marks a renewal reminder as delivered, so the lapsed list stops offering
 * these people back to the owner next time.
 *
 * Called only for customers a message actually reached. A failed send leaves
 * the membership unmarked, which is the safe direction: chasing somebody twice
 * is a nuisance, never chasing them is lost revenue.
 */
export async function markRenewalReminded(customerIds: string[], now = new Date()) {
  if (customerIds.length === 0) return 0
  const rows = await db
    .update(membership)
    .set({ renewalReminderSentAt: now, updatedAt: now })
    .where(and(
      inArray(membership.customerId, customerIds),
      isNull(membership.renewalReminderSentAt),
      sql`${membership.endDate} < current_date`,
      sql`${membership.endDate} >= current_date - 7`,
    ))
    .returning({ id: membership.id })
  return rows.length
}
