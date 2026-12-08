import { Router } from 'express'
import { z } from 'zod'
import { requireCtx } from '../../lib/context.js'
import { ok, paginated } from '../../lib/respond.js'
import { validate } from '../../middleware/validate.js'
import { requireOwner } from '../../middleware/rbac.js'
import { logger } from '../../lib/logger.js'
import { verifySignature, verifyWebhook } from './whatsapp.client.js'
import type { RawBodyRequest } from '../../app.js'
import * as whatsapp from './whatsapp.service.js'
import { audit } from '../../lib/audit.js'

/**
 * Campaign endpoints are Owner+. The webhook is mounted separately and
 * UNAUTHENTICATED, because Meta cannot present a Supabase token - see app.ts.
 */
export const whatsappRoutes = Router()
whatsappRoutes.use(requireOwner)

const uuid = z.string().uuid()

const audienceSchema = z.object({
  branchId: uuid.optional(),
  category: z.enum(['new', 'regular']).optional(),
  isActive: z.boolean().optional(),
  customerIds: z.array(uuid).max(1000).optional(),
  /** Members whose plan lapsed in the last week and have not been chased. */
  recentlyLapsed: z.boolean().optional(),
})

const campaignSchema = audienceSchema.extend({
  message: z.string().trim().min(1, 'Write a message.').max(700),
  templateName: z.string().trim().max(120).optional(),
})

const listSchema = z.object({
  branchId: uuid.optional(),
  messageType: z.enum(['utility', 'marketing']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
})

whatsappRoutes.get('/status', async (_req, res) => {
  ok(res, {
    configured: whatsapp.isConfigured(),
    note: whatsapp.isConfigured()
      ? 'Connected to the Meta Cloud API.'
      : 'Waiting on Meta business verification. Messages are recorded but not sent.',
  })
})

/**
 * Audience size and cost BEFORE anything is sent. The campaign screen calls
 * this so an owner sees "this will cost ~Rs 43" before committing.
 */
whatsappRoutes.post('/campaigns/preview', validate(audienceSchema), async (req, res) => {
  ok(res, await whatsapp.campaignPreview(requireCtx(req), req.body))
})

/**
 * Starts a campaign and returns 202 immediately - the send runs on the queue.
 * Poll GET /whatsapp/campaigns/:id for progress.
 *
 * Pass an Idempotency-Key, exactly as billing does: a retry returns the
 * campaign already in flight rather than starting a second one.
 */
whatsappRoutes.post('/campaigns', validate(campaignSchema), async (req, res) => {
  const key = req.header('Idempotency-Key')
  const result = await whatsapp.startCampaign(requireCtx(req), req.body, key)

  // Real money at Meta, sent to real customers. The audience filter is kept;
  // the recipients themselves are not.
  if (!result.replayed) {
    audit(req, {
      action: 'campaign.started',
      entity: 'whatsapp_campaign',
      entityId: result.campaignId,
      details: {
        audienceSize: result.audienceSize,
        category: req.body.category ?? null,
        isActive: req.body.isActive ?? null,
        recentlyLapsed: req.body.recentlyLapsed ?? null,
      },
    })
  }

  res.status(202).json({ data: result })
})

/** Poll target: queued -> sending -> done | failed, with live counters. */
whatsappRoutes.get('/campaigns/:id', async (req, res) => {
  ok(res, await whatsapp.campaignStatus(requireCtx(req), String(req.params.id)))
})

whatsappRoutes.get('/campaigns', async (req, res) => {
  const branchId = (req.query as { branchId?: string }).branchId
  ok(res, await whatsapp.listCampaigns(requireCtx(req), branchId))
})

whatsappRoutes.get('/messages', validate(listSchema, 'query'), async (req, res) => {
  const q = req.query as unknown as z.infer<typeof listSchema>
  const { rows, total } = await whatsapp.listMessages(requireCtx(req), q)
  paginated(res, rows, { page: q.page, pageSize: q.pageSize, total })
})

/**
 * Meta's delivery webhook. Mounted OUTSIDE the authenticated router - Meta
 * has no Supabase token, and cannot get one.
 *
 * The GET is Meta's one-time handshake: it sends a challenge and a token you
 * chose, and echoing the challenge back proves you own the endpoint. The token
 * comparison is what keeps a stranger from registering themselves.
 */
export const whatsappWebhookRoutes = Router()

whatsappWebhookRoutes.get('/', (req, res) => {
  const challenge = verifyWebhook(req.query as Record<string, string>)
  if (challenge === null) {
    res.status(403).send('Forbidden')
    return
  }
  res.status(200).send(challenge)
})

whatsappWebhookRoutes.post('/', async (req, res) => {
  /*
   * Signature first, before anything is read from the body.
   *
   * This endpoint sits outside the authenticated router because Meta has no
   * token to present. The HMAC is therefore the ONLY thing distinguishing a
   * real delivery receipt from a stranger posting whatever they like, and
   * without it the endpoint was an open write onto whatsapp_message rows.
   */
  const signed = verifySignature(
    (req as RawBodyRequest).rawBody,
    req.header('x-hub-signature-256'),
  )

  if (!signed) {
    logger.warn({ ip: req.ip }, 'whatsapp webhook rejected: bad or missing signature')
    res.status(403).send('Forbidden')
    return
  }

  // Always 200 once the caller is proven to be Meta. They retry anything else,
  // and a delivery receipt is not worth a retry storm if our own processing
  // hiccups.
  res.status(200).send('OK')

  try {
    const result = await whatsapp.applyStatusWebhook(req.body)
    if (result.received > 0) {
      logger.debug(result, 'whatsapp delivery statuses applied')
    }
  } catch (err) {
    logger.error({ err }, 'failed to apply whatsapp webhook')
  }

  /*
   * Separately, and in its own try: an inbound STOP must still be honoured even
   * if applying delivery statuses just failed. Ignoring what a customer typed
   * because a receipt update went wrong is how a number gets restricted.
   */
  try {
    const inbound = await whatsapp.applyInboundWebhook(req.body)
    if (inbound.optedOut > 0) {
      logger.info(inbound, 'whatsapp opt-outs applied from inbound messages')
    }
  } catch (err) {
    logger.error({ err }, 'failed to apply whatsapp inbound messages')
  }
})
