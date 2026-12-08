import type { Ctx } from '../../lib/context.js'
import { resolveBranchScope } from '../../lib/context.js'
import { AppError, businessRule } from '../../lib/errors.js'
import { logger } from '../../lib/logger.js'
import { startOfMonth } from '../../lib/period.js'
import { DEFAULT_MONTHLY_MARKETING_CAP } from '../../db/schema/core.js'
import { maskPhone, normalizePhone } from '../../lib/phone.js'
import { recordSystem } from '../audit/audit.repo.js'
import * as customers from '../customer/customer.repo.js'
import type { BranchSettings } from '../../db/schema/core.js'
import * as client from './whatsapp.client.js'
import * as repo from './whatsapp.repo.js'
import { QUEUE, enqueue } from '../../jobs/index.js'

/**
 * Two use cases, and only two:
 *
 *   utility   - the bill, plus a Google review link where the branch has one,
 *               automatic after billing
 *   marketing - a promotional campaign an owner sends by hand, rate limited
 *
 * No birthday wishes, no scheduled sends, no auto-offers. That restraint is a
 * product decision, and it is also roughly a 7x cost difference per message:
 * utility ~Rs 0.115 against marketing ~Rs 0.86.
 */

/**
 * Template names, as approved in Meta Business Manager.
 *
 * TWO BILL TEMPLATES, because a branch need not have a Google review link and
 * Meta refuses a template variable that is empty. With one template, a branch
 * that had not entered its link sent every bill with "" as the link and every
 * bill was refused - the customer got nothing. `BILL` is the same receipt
 * without the review line.
 */
export const TEMPLATES = {
  BILL_WITH_REVIEW: 'bill_with_review_link',
  BILL: 'bill_receipt',
  PROMOTION: 'salon_promotion',
} as const

/**
 * Marketing messages per CALENDAR MONTH, in salon time.
 *
 * A cap exists so a mistyped audience cannot quietly run up a Meta bill. It is
 * monthly rather than daily because that is how the spend is actually
 * budgeted - a campaign goes out to everyone at once, and a per-day ceiling
 * refused a perfectly normal send while controlling nothing over the month.
 */
/* Single source of truth, shared with the platform admin surface. */
export { DEFAULT_MONTHLY_MARKETING_CAP }

/** India marketing rate. Utility is ~Rs 0.115 - roughly 7x cheaper. */
const MARKETING_COST_PER_MESSAGE = 0.86

export const isConfigured = client.isConfigured

/**
 * Sends the bill, and the review link where the branch has one. Called by the
 * post-billing job, never inline - the receptionist should not wait on Meta to
 * finish a sale.
 */
export async function sendBillMessage(invoiceId: string) {
  const inv = await repo.invoiceForMessage(invoiceId)

  if (!inv) {
    logger.warn({ invoiceId }, 'invoice vanished before its WhatsApp message')
    return { sent: false, reason: 'invoice-not-found' as const }
  }
  if (!inv.customerId || !inv.customerPhone) {
    // Anonymous walk-in - nothing to send to, and that is a normal outcome.
    return { sent: false, reason: 'anonymous-walkin' as const }
  }
  if (inv.status === 'voided') {
    return { sent: false, reason: 'invoice-voided' as const }
  }

  // The job retries on failure; without this a retry after a partial success
  // would charge Meta twice and message the customer twice.
  if (await repo.alreadySentForInvoice(invoiceId)) {
    return { sent: false, reason: 'already-sent' as const }
  }

  // Blank counts as absent: a link that is only spaces is still empty to Meta.
  const reviewUrl = inv.googleReviewUrl?.trim() || null
  const templateName = reviewUrl ? TEMPLATES.BILL_WITH_REVIEW : TEMPLATES.BILL

  const result = await client.sendTemplate({
    phone: inv.customerPhone,
    templateName,
    components: [{
      type: 'body',
      parameters: [
        { type: 'text', text: inv.customerName ?? 'there' },
        { type: 'text', text: inv.franchiseName },
        { type: 'text', text: inv.invoiceNumber },
        { type: 'text', text: inv.totalAmount },
        ...(reviewUrl ? [{ type: 'text' as const, text: reviewUrl }] : []),
      ],
    }],
  })

  await repo.logMessage({
    branchId: inv.branchId,
    customerId: inv.customerId,
    invoiceId: inv.invoiceId,
    phone: inv.customerPhone,
    messageType: 'utility',
    templateName,
    body: `Bill ${inv.invoiceNumber} for Rs ${inv.totalAmount}`,
    status: result.ok ? 'sent' : 'failed',
    externalId: result.ok ? result.externalId : null,
    errorMessage: result.ok ? null : result.error,
  })

  if (!result.ok && result.retryable) {
    // Throwing hands the job back to pg-boss, which retries with backoff.
    throw new Error(`WhatsApp send failed: ${result.error}`)
  }

  return { sent: result.ok, reason: result.ok ? ('sent' as const) : ('failed' as const) }
}

// -------------------------------------------------------------- campaigns

/**
 * How much of this month's promotional allowance a branch has left.
 *
 * ONE calculation, used by the preview, by the start-of-campaign check and by
 * the worker, so the three can never disagree. Left = the cap, less what was
 * actually sent this month, less what campaigns still in flight have been
 * promised (see marketingReservedThisMonth). The worker passes its own id so
 * its own reservation does not count against it.
 */
async function monthlyAllowance(ctx: Ctx, branchId: string, excludeCampaignId?: string) {
  // Salon-local month boundary, not UTC - see lib/period.ts.
  const since = startOfMonth(new Date())
  const [sentThisMonth, reservedThisMonth, branch] = await Promise.all([
    repo.marketingSentThisMonth(branchId, since),
    repo.marketingReservedThisMonth(branchId, since, excludeCampaignId),
    repo.branchForCtx(ctx, branchId),
  ])
  const cap = (branch?.settings as BranchSettings | null)?.whatsappMonthlyMarketingCap
    ?? DEFAULT_MONTHLY_MARKETING_CAP
  return {
    cap,
    sentThisMonth,
    reservedThisMonth,
    remaining: Math.max(cap - sentThisMonth - reservedThisMonth, 0),
  }
}

export async function campaignPreview(ctx: Ctx, input: {
  branchId?: string
  category?: 'new' | 'regular'
  isActive?: boolean
  customerIds?: string[]
  recentlyLapsed?: boolean
}) {
  const branchId = resolveBranchScope(ctx, input.branchId)
  if (!branchId) throw businessRule('Choose a branch.')

  const [audience, allowance] = await Promise.all([
    repo.audienceFor(ctx, input),
    monthlyAllowance(ctx, branchId),
  ])

  const { cap, sentThisMonth, remaining } = allowance

  // Rs 0.86 per marketing message, India.
  const willSend = Math.min(audience.length, remaining)
  const estimatedCost = (willSend * MARKETING_COST_PER_MESSAGE).toFixed(2)

  return {
    audienceSize: audience.length,
    sentThisMonth,
    /** Promised to campaigns that are queued or still sending. */
    queuedThisMonth: allowance.reservedThisMonth,
    monthlyCap: cap,
    remainingThisMonth: remaining,
    willSend,
    estimatedCost,
    /** True when the cap would silently truncate the send. */
    willTruncate: audience.length > remaining,
  }
}

/**
 * Records a campaign and hands it to a background job.
 *
 * Returns immediately with an id to poll. The send loop used to run inside the
 * request: at the default cap of 50 that was survivable, but the cap accepts up
 * to 10,000, and a request making thousands of sequential Meta calls outlives
 * any proxy timeout. The owner would then see a failure and press send again.
 */
export async function startCampaign(ctx: Ctx, input: {
  branchId?: string
  templateName?: string
  message: string
  category?: 'new' | 'regular'
  isActive?: boolean
  customerIds?: string[]
  recentlyLapsed?: boolean
}, idempotencyKey?: string) {
  const branchId = resolveBranchScope(ctx, input.branchId)
  if (!branchId) throw businessRule('Choose a branch.')

  if (!client.isConfigured()) {
    throw businessRule('WhatsApp is not connected yet. Waiting on Meta business verification.')
  }

  // Replay protection: a retry returns the campaign already in flight rather
  // than starting a second one.
  if (idempotencyKey) {
    const prior = await repo.findCampaignByKey(branchId, idempotencyKey)
    if (prior) {
      return { campaignId: prior.id, audienceSize: prior.total, replayed: true }
    }
  }

  const preview = await campaignPreview(ctx, input)

  if (preview.audienceSize === 0) {
    throw businessRule('No customers match that selection.')
  }
  // Refuses rather than truncating - an owner who believes they reached 200
  // customers when 50 went out has been misled about something they paid for.
  if (preview.willTruncate) {
    throw new AppError(
      'RATE_LIMITED',
      `Only ${preview.remainingThisMonth} of this month's ${preview.monthlyCap} messages are left, but this campaign needs ${preview.audienceSize}. Narrow the audience, or send the rest next month.`,
      preview,
    )
  }

  const campaign = await repo.createCampaign({
    franchiseId: ctx.franchiseId,
    branchId,
    createdBy: ctx.userId,
    message: input.message,
    templateName: input.templateName ?? TEMPLATES.PROMOTION,
    /*
     * EVERY filter the preview used, or the worker sends to a different
     * audience from the one the owner approved. `recentlyLapsed` was missing
     * here: the preview and the cap check ran on the handful of members whose
     * plan had just lapsed, and the worker then messaged every opted-in
     * customer in the business.
     */
    audience: {
      category: input.category,
      isActive: input.isActive,
      customerIds: input.customerIds,
      recentlyLapsed: input.recentlyLapsed,
    },
    total: preview.audienceSize,
    estimatedCost: preview.estimatedCost,
    idempotencyKey: idempotencyKey ?? null,
  })

  await enqueue(QUEUE.SEND_CAMPAIGN, { campaignId: campaign.id })

  return { campaignId: campaign.id, audienceSize: campaign.total, replayed: false }
}

/**
 * The worker. Re-resolves the audience from the stored filter and sends,
 * updating counters as it goes so a poller sees real progress.
 */
export async function runCampaign(campaignId: string) {
  const campaign = await repo.loadCampaignForWorker(campaignId)
  if (!campaign) return { ran: false, reason: 'not-found' as const }
  if (campaign.status !== 'queued') {
    // A pg-boss retry after a partial run must not re-send what already went.
    return { ran: false, reason: 'already-started' as const }
  }

  await repo.markCampaignSending(campaignId)

  const workerCtx = {
    franchiseId: campaign.franchiseId,
    branchId: campaign.branchId,
  } as Ctx

  let sent = 0
  let failed = 0

  try {
    const resolved = await repo.audienceFor(workerCtx, {
      category: campaign.audience.category as 'new' | 'regular' | undefined,
      isActive: campaign.audience.isActive,
      customerIds: campaign.audience.customerIds,
      recentlyLapsed: campaign.audience.recentlyLapsed,
    })

    /*
     * NEVER MORE THAN THE OWNER APPROVED. The audience is re-resolved here, and
     * customers who opted in since the campaign was started would otherwise be
     * added to a send - and a cost - nobody agreed to.
     */
    const audience = resolved.slice(0, campaign.total)

    /*
     * AND NEVER PAST THE CAP. It was checked when the campaign was started, but
     * the cap can be lowered and other campaigns can send in between. Same rule
     * as at the start: refuse rather than truncate, because an owner who
     * believes they reached 200 customers when 50 went out has been misled
     * about something they paid for.
     */
    const { remaining } = await monthlyAllowance(workerCtx, campaign.branchId, campaignId)
    if (audience.length > remaining) {
      const error = `Not sent: this branch has ${remaining} promotional messages left this month and this campaign needed ${audience.length}.`
      await repo.finishCampaign(campaignId, { sent: 0, failed: 0, estimatedCost: '0.00', error })
      logger.warn({ campaignId, remaining, needed: audience.length }, 'campaign refused at send time: over the monthly cap')
      return { ran: false, reason: 'over-cap' as const }
    }

    /*
     * Who a renewal reminder actually reached. Collected as the loop runs and
     * written once at the end rather than per message: marking somebody as
     * chased is bookkeeping, and it must never sit between two sends.
     */
    const reminded: string[] = []

    for (const [index, person] of audience.entries()) {
      const result = await client.sendTemplate({
        phone: person.phone,
        templateName: campaign.templateName,
        components: [{
          type: 'body',
          parameters: [
            { type: 'text', text: person.name },
            { type: 'text', text: campaign.message },
          ],
        }],
      })

      await repo.logMessage({
        branchId: campaign.branchId,
        customerId: person.id,
        invoiceId: null,
        phone: person.phone,
        messageType: 'marketing',
        templateName: campaign.templateName,
        body: campaign.message,
        status: result.ok ? 'sent' : 'failed',
        externalId: result.ok ? result.externalId : null,
        errorMessage: result.ok ? null : result.error,
      })

      if (result.ok) {
        sent += 1
        if (campaign.audience.recentlyLapsed) reminded.push(person.id)
      } else {
        failed += 1
      }

      // Flush progress periodically rather than per message - enough for a
      // live progress bar without a write per send.
      if ((index + 1) % 5 === 0) {
        await repo.updateCampaignProgress(campaignId, sent, failed)
      }
    }

    /*
     * Mark the lapsed members who were actually reached, so next week's list
     * offers the owner the people they have not chased yet rather than the
     * same names again.
     */
    const remindedCount = await repo.markRenewalReminded(reminded)

    await repo.finishCampaign(campaignId, {
      sent, failed, estimatedCost: (sent * MARKETING_COST_PER_MESSAGE).toFixed(2),
    })
    logger.info({ campaignId, sent, failed, remindedCount }, 'whatsapp campaign finished')
    return { ran: true, sent, failed }
  } catch (err) {
    await repo.finishCampaign(campaignId, {
      sent, failed,
      estimatedCost: (sent * MARKETING_COST_PER_MESSAGE).toFixed(2),
      error: String(err),
    })
    logger.error({ err, campaignId, sent, failed }, 'whatsapp campaign failed')
    return { ran: true, sent, failed, error: String(err) }
  }
}

/**
 * Poll target. `estimatedCost` is still returned - it belongs in reporting -
 * but the campaign screen deliberately does not render it.
 */
export async function campaignStatus(ctx: Ctx, id: string) {
  const c = await repo.findCampaign(ctx, id)
  if (!c) throw new AppError('NOT_FOUND', 'Campaign not found.')
  return {
    campaignId: c.id,
    status: c.status,
    total: c.total,
    sent: c.sent,
    failed: c.failed,
    estimatedCost: c.estimatedCost,
    error: c.error,
    createdAt: c.createdAt,
    finishedAt: c.finishedAt,
  }
}

export async function listCampaigns(ctx: Ctx, branchIdParam?: string) {
  const branchId = resolveBranchScope(ctx, branchIdParam)
  return repo.listCampaigns(ctx, branchId)
}

export async function listMessages(ctx: Ctx, query: {
  branchId?: string
  messageType?: 'utility' | 'marketing'
  page: number
  pageSize: number
}) {
  const branchId = resolveBranchScope(ctx, query.branchId)
  return repo.listMessages(ctx, branchId, query)
}

/** Delivery receipts from Meta. Unauthenticated by necessity - see the route. */
export async function applyStatusWebhook(payload: unknown) {
  const updates = client.parseStatusWebhook(payload)
  let applied = 0

  for (const u of updates) {
    const row = await repo.updateStatusByExternalId(u.externalId, u.status, u.errorMessage)
    if (row) applied += 1
  }

  return { received: updates.length, applied }
}

/**
 * Acts on what a customer actually typed back.
 *
 * ONLY EVER REMOVES CONSENT. There is no inbound path that grants it: a webhook
 * carries no proof of who is holding the handset, and the safe direction for an
 * unauthenticated signal is the one that sends fewer messages, not more.
 * Opting someone in stays a deliberate act at the counter.
 *
 * Never throws. The caller has already returned 200 to Meta, who retry anything
 * else, and a retry storm over a failed opt-out helps nobody.
 */
export async function applyInboundWebhook(payload: unknown) {
  const inbound = client.parseInboundMessages(payload)
  let optedOut = 0

  for (const message of inbound) {
    if (!client.isStopRequest(message.text)) continue

    /*
     * Meta reports the number with its country code; we store ten digits.
     * A number we cannot normalise is one we could never have messaged.
     */
    let phone: string
    try {
      phone = normalizePhone(message.from)
    } catch {
      continue
    }

    /*
     * Whose message is this answering? The replied-to message if Meta says,
     * otherwise every salon that has messaged this number through our shared
     * sender. See franchiseOfMessage / franchisesThatMessaged in the repo.
     */
    const replyTo = message.contextId ? await repo.franchiseOfMessage(message.contextId) : null
    const franchiseIds = replyTo ? [replyTo] : await repo.franchisesThatMessaged(phone)
    if (franchiseIds.length === 0) {
      // Nobody has ever messaged this number through the platform, so there is
      // nothing to stop.
      logger.info({ phone: maskPhone(phone) }, 'stop request from an unmessaged number')
      continue
    }

    for (const franchiseId of franchiseIds) {
      const row = await customers.optOutByPhone(franchiseId, phone)
      if (!row) continue
      optedOut += 1

      await recordSystem(franchiseId, {
        job: 'whatsapp-inbound',
        action: 'customer.marketing_opt_out',
        entity: 'customer',
        entityId: row.id,
        details: { reason: 'inbound stop request', matchedBy: replyTo ? 'reply' : 'sender' },
      })
    }

    logger.info({ phone: maskPhone(phone), salons: franchiseIds.length }, 'customer opted out by inbound message')
  }

  return { received: inbound.length, optedOut }
}
