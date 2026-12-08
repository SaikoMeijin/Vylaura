import { Router } from 'express'
import { z } from 'zod'
import { requireCtx } from '../../lib/context.js'
import { AppError } from '../../lib/errors.js'
import { created, ok } from '../../lib/respond.js'
import { validate } from '../../middleware/validate.js'
import { requireOwner, requireRole } from '../../middleware/rbac.js'
import * as catalog from './catalog.service.js'
import { audit } from '../../lib/audit.js'
import { blockingProblems, buildTemplate, parseWorkbook } from './menu-import.js'
import { draftFromText, isConfigured as aiIsConfigured } from './menu-ai.js'
import {
  createCategorySchema, createComboSchema, createDiscountRuleSchema,
  createServiceSchema, listCombosSchema, listServicesSchema,
  updateCategorySchema, updateComboSchema, updateDiscountRuleSchema,
  updateServiceSchema,
  type ListCombosQuery, type ListServicesQuery,
} from './catalog.schema.js'

/** Everyone who bills needs to READ the menu. Only Owner+ may change it. */
const canRead = requireRole('super_owner', 'owner', 'receptionist', 'staff')

export const serviceRoutes = Router()
export const comboRoutes = Router()
export const categoryRoutes = Router()
export const discountRuleRoutes = Router()

// ---------------------------------------------------------------- categories

categoryRoutes.get('/', canRead, async (req, res) => {
  ok(res, await catalog.listCategories(requireCtx(req)))
})

categoryRoutes.post('/', requireOwner, validate(createCategorySchema), async (req, res) => {
  created(res, await catalog.createCategory(requireCtx(req), req.body))
})

categoryRoutes.patch('/:id', requireOwner, validate(updateCategorySchema), async (req, res) => {
  ok(res, await catalog.updateCategory(requireCtx(req), String(req.params.id), req.body))
})

categoryRoutes.delete('/:id', requireOwner, async (req, res) => {
  ok(res, await catalog.deleteCategory(requireCtx(req), String(req.params.id)))
})

// ------------------------------------------------------------------ services

/**
 * Pass ?gender=male to get men's services plus everything unisex - that is the
 * billing screen's view, and it cuts 131 services down to about 43.
 */
serviceRoutes.get('/', canRead, validate(listServicesSchema, 'query'), async (req, res) => {
  const q = req.query as unknown as ListServicesQuery
  ok(res, await catalog.listServices(requireCtx(req), q))
})

serviceRoutes.post('/', requireOwner, validate(createServiceSchema), async (req, res) => {
  const row = await catalog.createService(requireCtx(req), req.body)
  audit(req, {
    action: 'service.created',
    entity: 'service',
    entityId: row.id,
    details: { name: row.name, price: row.price, branchId: row.branchId },
  })
  created(res, row)
})

serviceRoutes.patch('/:id', requireOwner, validate(updateServiceSchema), async (req, res) => {
  const row = await catalog.updateService(requireCtx(req), String(req.params.id), req.body)
  // A price change is money. The new figure is recorded, not just the fact.
  audit(req, {
    action: 'service.updated',
    entity: 'service',
    entityId: row.id,
    details: { fields: Object.keys(req.body as object), price: row.price },
  })
  ok(res, row)
})

serviceRoutes.delete('/:id', requireOwner, async (req, res) => {
  const row = await catalog.deleteService(requireCtx(req), String(req.params.id))
  audit(req, { action: 'service.deleted', entity: 'service', entityId: row.id })
  ok(res, row)
})

// -------------------------------------------------------------------- combos

comboRoutes.get('/', canRead, validate(listCombosSchema, 'query'), async (req, res) => {
  const q = req.query as unknown as ListCombosQuery
  ok(res, await catalog.listCombos(requireCtx(req), q))
})

/*
 * A combo is a price, so it is audited as a service is: the actions existed in
 * AuditAction from the start but nothing ever wrote them.
 */
comboRoutes.post('/', requireOwner, validate(createComboSchema), async (req, res) => {
  const row = await catalog.createCombo(requireCtx(req), req.body)
  audit(req, {
    action: 'combo.created',
    entity: 'service_combo',
    entityId: row.id,
    details: { name: row.name, comboPrice: row.comboPrice, branchId: row.branchId },
  })
  created(res, row)
})

comboRoutes.patch('/:id', requireOwner, validate(updateComboSchema), async (req, res) => {
  const row = await catalog.updateCombo(requireCtx(req), String(req.params.id), req.body)
  audit(req, {
    action: 'combo.updated',
    entity: 'service_combo',
    entityId: row.id,
    details: { fields: Object.keys(req.body as object), comboPrice: row.comboPrice },
  })
  ok(res, row)
})

comboRoutes.delete('/:id', requireOwner, async (req, res) => {
  const row = await catalog.deleteCombo(requireCtx(req), String(req.params.id))
  audit(req, { action: 'combo.deleted', entity: 'service_combo', entityId: row.id })
  ok(res, row)
})

// ------------------------------------------------------------ discount rules

discountRuleRoutes.get('/', canRead, async (req, res) => {
  const branchId = (req.query as { branchId?: string }).branchId
  ok(res, await catalog.listDiscountRules(requireCtx(req), branchId))
})

/** Only the rules live right now - drives the billing screen's discount banner. */
discountRuleRoutes.get('/applicable', canRead, async (req, res) => {
  const branchId = (req.query as { branchId?: string }).branchId
  ok(res, await catalog.applicableRules(requireCtx(req), branchId))
})

discountRuleRoutes.post('/', requireOwner, validate(createDiscountRuleSchema), async (req, res) => {
  const row = await catalog.createDiscountRule(requireCtx(req), req.body)
  audit(req, {
    action: 'discount_rule.created',
    entity: 'discount_rule',
    entityId: row.id,
    details: { name: row.name, percentOff: row.percentOff, type: row.type },
  })
  created(res, row)
})

discountRuleRoutes.patch('/:id', requireOwner, validate(updateDiscountRuleSchema), async (req, res) => {
  const row = await catalog.updateDiscountRule(requireCtx(req), String(req.params.id), req.body)
  audit(req, {
    action: 'discount_rule.updated',
    entity: 'discount_rule',
    entityId: row.id,
    details: { name: row.name, percentOff: row.percentOff },
  })
  ok(res, row)
})

discountRuleRoutes.delete('/:id', requireOwner, async (req, res) => {
  const row = await catalog.deleteDiscountRule(requireCtx(req), String(req.params.id))
  audit(req, { action: 'discount_rule.deleted', entity: 'discount_rule', entityId: row.id })
  ok(res, row)
})

/**
 * ------------------------------------------------------------------------
 * MENU IMPORT
 *
 * Two ways in, one way to commit. A spreadsheet is read exactly; a pasted menu
 * is structured by a model. Both produce a DRAFT that nothing writes to the
 * database until a person has looked at the prices and pressed Confirm.
 *
 * That gate is the whole design. An import that gets a price wrong does not
 * fail loudly - it produces a plausible catalogue that overcharges every
 * customer until somebody notices.
 * ------------------------------------------------------------------------
 */

/** The blank spreadsheet, with instructions and four example rows. */
serviceRoutes.get('/import/template', requireOwner, async (_req, res) => {
  const buffer = await buildTemplate()
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  res.setHeader('Content-Disposition', 'attachment; filename="vylaura-menu-template.xlsx"')
  res.send(buffer)
})

/**
 * Reads an uploaded spreadsheet into a draft. EXACT: no model involved.
 *
 * Sent as a base64 data URL through the JSON body, for the same reason the logo
 * upload is: a multipart parser is another dependency in the request path of a
 * payments system, and this is one small file.
 */
serviceRoutes.post(
  '/import/parse',
  requireOwner,
  validate(z.object({ file: z.string().min(1).max(6_000_000) })),
  async (req, res) => {
    const raw = (req.body as { file: string }).file
    const base64 = raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw

    let bytes: Buffer
    try {
      bytes = Buffer.from(base64, 'base64')
    } catch {
      throw new AppError('VALIDATION_FAILED', 'That file could not be read.')
    }
    if (bytes.byteLength === 0) {
      throw new AppError('VALIDATION_FAILED', 'That file is empty.')
    }

    const draft = await parseWorkbook(bytes)
    ok(res, { ...draft, blocking: blockingProblems(draft.rows) })
  },
)

/** Structures a pasted menu. Convenience; the spreadsheet is the exact path. */
serviceRoutes.post(
  '/import/paste',
  requireOwner,
  validate(z.object({ text: z.string().min(1).max(60_000) })),
  async (req, res) => {
    const draft = await draftFromText((req.body as { text: string }).text)
    ok(res, { ...draft, blocking: blockingProblems(draft.rows) })
  },
)

/** Whether the paste box can work on this server. */
serviceRoutes.get('/import/status', requireOwner, (_req, res) => {
  ok(res, {
    templateAvailable: true,
    pasteAvailable: aiIsConfigured(),
    note: aiIsConfigured()
      ? 'Both the spreadsheet and the paste box are available.'
      : 'Reading a pasted menu is not switched on. Use the spreadsheet template.',
  })
})

/**
 * Writes a reviewed draft into the catalogue.
 *
 * The rows sent here are the ones ON SCREEN, after any edits - not the ones
 * parsed earlier. The server re-validates them, because a draft that came back
 * from a browser is input like any other.
 */
serviceRoutes.post(
  '/import/commit',
  requireOwner,
  validate(z.object({
    rows: z.array(z.object({
      category: z.string().trim().min(1).max(120),
      name: z.string().trim().min(1).max(160),
      price: z.string().regex(/^\d{1,8}(\.\d{1,2})?$/, 'Prices must be a plain number.'),
      gender: z.enum(['male', 'female', 'unisex']),
      isPriceVariable: z.boolean(),
    })).min(1, 'There is nothing to import.').max(1000),
  })),
  async (req, res) => {
    const ctx = requireCtx(req)
    const { rows } = req.body as {
      rows: {
        category: string; name: string; price: string
        gender: 'male' | 'female' | 'unisex'; isPriceVariable: boolean
      }[]
    }

    const result = await catalog.commitMenuDraft(ctx, rows)

    audit(req, {
      action: 'service.created',
      entity: 'service',
      details: {
        via: 'menu-import',
        servicesCreated: result.servicesCreated,
        categoriesCreated: result.categoriesCreated,
      },
    })

    created(res, result)
  },
)
