import { Router } from 'express'
import { z } from 'zod'
import { requireCtx } from '../../lib/context.js'
import { ok, paginated } from '../../lib/respond.js'
import { validate } from '../../middleware/validate.js'
import { requireOwner } from '../../middleware/rbac.js'
import * as reviews from './reviews.service.js'
import { audit } from '../../lib/audit.js'

/** Reviews are Owner+ - receptionists and staff have no access. */
export const reviewRoutes = Router()
reviewRoutes.use(requireOwner)

const uuid = z.string().uuid()

const listSchema = z.object({
  branchId: uuid.optional(),
  replyStatus: z.enum(['none', 'awaiting_approval', 'sent', 'skipped']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
})

const approveSchema = z.object({
  /** Send an edited version instead of the draft. */
  reply: z.string().trim().min(1).max(1000).optional(),
})

reviewRoutes.get('/status', async (_req, res) => {
  ok(res, {
    googleConfigured: reviews.isConfigured(),
    aiConfigured: reviews.aiIsConfigured(),
    note: reviews.isConfigured()
      ? 'Connected to Google Business Profile.'
      : 'Waiting on Google Business Profile API access (restricted scope).',
  })
})

reviewRoutes.get('/', validate(listSchema, 'query'), async (req, res) => {
  const q = req.query as unknown as z.infer<typeof listSchema>
  const { rows, total } = await reviews.list(requireCtx(req), q)
  paginated(res, rows, { page: q.page, pageSize: q.pageSize, total })
})

reviewRoutes.get('/stats', async (req, res) => {
  const branchId = (req.query as { branchId?: string }).branchId
  ok(res, await reviews.stats(requireCtx(req), branchId))
})

/** Publishes the draft, or an edited version, to Google. */
reviewRoutes.post('/:id/approve', validate(approveSchema), async (req, res) => {
  const body = req.body as z.infer<typeof approveSchema>
  const row = await reviews.approveReply(requireCtx(req), String(req.params.id), body.reply)
  // This publishes text under the salon's name, permanently and in public.
  audit(req, {
    action: 'review.replied',
    entity: 'review',
    entityId: row.id,
    details: { edited: Boolean(body.reply) },
  })
  ok(res, row)
})

reviewRoutes.post('/:id/skip', async (req, res) => {
  const row = await reviews.skipReply(requireCtx(req), String(req.params.id))
  audit(req, { action: 'review.skipped', entity: 'review', entityId: row.id })
  ok(res, row)
})
