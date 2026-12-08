import { Router } from 'express'
import { z } from 'zod'
import { ok, created, paginated } from '../../lib/respond.js'
import { validate } from '../../middleware/validate.js'
import { AppError, notFound } from '../../lib/errors.js'
import { requirePlatform } from '../../middleware/platform-auth.js'
import { recordSystem } from '../audit/audit.repo.js'
import { blockingProblems, buildTemplate, parseWorkbook } from '../catalog/menu-import.js'
import { draftFromText, isConfigured as aiIsConfigured } from '../catalog/menu-ai.js'
import { commitMenuDraft } from '../catalog/catalog.repo.js'
import * as repo from './platform.repo.js'
import { startOfMonth } from '../../lib/period.js'
import { appointSuperOwner, assertNotPlatformAdministrator, provisionFranchise } from './platform.service.js'

/**
 * Vylaura's own administration surface.
 *
 * MOUNTED SEPARATELY from `/api/v1`, behind `authenticatePlatform`, and it never
 * produces a tenant context. Nothing here reads a salon's customers, invoices or
 * revenue: it counts them and it configures accounts. That boundary is what
 * keeps the Data Processing Addendum honest, since clients are told Vylaura
 * processes their data only on their instructions.
 *
 * Every action that changes something is written to the audit trail with the
 * platform administrator's own email, so provisioning stops being an untracked
 * SQL console session and starts being a record.
 */
export const platformRoutes = Router()

const provisionSchema = z.object({
  franchiseName: z.string().trim().min(1, 'Enter the business name.').max(160),
  /** Optional: plenty of salons are below the GST registration threshold. */
  gstin: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  branch: z.object({
    code: z.string().trim().min(2).max(10)
      .regex(/^[A-Z0-9]+$/i, 'Use capitals and digits only, e.g. MUM01'),
    name: z.string().trim().min(1, 'Enter a branch name.').max(120),
    address: z.string().trim().max(300).nullable().optional(),
    phone: z.string().trim().max(20).nullable().optional(),
  }),
  owner: z.object({
    name: z.string().trim().min(1, 'Enter the owner\'s name.').max(120),
    email: z.string().trim().email('Enter a valid email address.').max(160),
    phone: z.string().trim().max(20).nullable().optional(),
  }),
})

/**
 * Browsing hundreds of salons. Coerced from strings because these arrive as
 * query parameters, and capped at 100 a page so a mistyped pageSize cannot ask
 * the database to build the entire platform in one response.
 */
const listSchema = z.object({
  q: z.string().trim().max(120).optional(),
  status: z.enum(['active', 'suspended', 'onboarding', 'quiet']).optional(),
  sort: z.enum(['name', 'activity', 'newest']).default('name'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
})

const franchisePatchSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  gstin: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
}).refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' })

const suspendSchema = z.object({
  reason: z.string().trim().min(3, 'Say why, so the next person knows.').max(300),
})

const adminSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(160),
})

// ------------------------------------------------------------------ overview

/** Who am I, and how big is the platform. The dashboard header. */
platformRoutes.get('/me', async (req, res) => {
  const me = requirePlatform(req)
  ok(res, { ...me, totals: await repo.platformTotals() })
})

platformRoutes.get('/franchises', validate(listSchema, 'query'), async (req, res) => {
  const q = req.query as unknown as z.infer<typeof listSchema>
  const { rows, total } = await repo.listFranchises(q)
  paginated(res, rows, { page: q.page, pageSize: q.pageSize, total })
})

/** One franchise: its particulars, its Super Owners, its branches. No data. */
platformRoutes.get('/franchises/:id', async (req, res) => {
  const id = String(req.params.id)
  const f = await repo.findFranchise(id)
  if (!f) throw notFound('Franchise')

  const [owners, branches] = await Promise.all([
    repo.franchiseOwners(id),
    repo.franchiseBranches(id),
  ])

  ok(res, {
    id: f.id,
    name: f.name,
    gstin: f.gstin,
    address: f.address,
    phone: f.phone,
    createdAt: f.createdAt,
    suspendedAt: f.suspendedAt,
    suspendedReason: f.suspendedReason,
    owners,
    branches,
  })
})

// -------------------------------------------------------------- provisioning

platformRoutes.post('/franchises', validate(provisionSchema), async (req, res) => {
  const me = requirePlatform(req)
  const result = await provisionFranchise(req.body as z.infer<typeof provisionSchema>)

  await recordSystem(result.franchise.id, {
    job: `platform:${me.email}`,
    ip: req.ip ?? null,
    action: 'franchise.provisioned',
    entity: 'franchise',
    entityId: result.franchise.id,
    branchId: result.branch.id,
    details: {
      name: result.franchise.name,
      branchCode: result.branch.code,
      ownerEmail: result.owner.email,
      by: me.email,
    },
  })

  created(res, result)
})

platformRoutes.patch('/franchises/:id', validate(franchisePatchSchema), async (req, res) => {
  const me = requirePlatform(req)
  const id = String(req.params.id)
  const row = await repo.updateFranchise(id, req.body as z.infer<typeof franchisePatchSchema>)
  if (!row) throw notFound('Franchise')

  await recordSystem(id, {
    job: `platform:${me.email}`,
    ip: req.ip ?? null,
    action: 'franchise.updated',
    entity: 'franchise',
    entityId: id,
    details: { fields: Object.keys(req.body as object), by: me.email },
  })

  ok(res, row)
})

/* ------------------------------------------------------------------------
 * ONBOARDING A SALON'S MENU
 *
 * A salon cannot raise a single bill until its catalogue exists, so a menu is
 * part of opening one, not an afterthought. This is why "Needs setup" is a
 * bucket on the platform screen at all.
 *
 * IT IMPORTS THEIR PRICE LIST. IT DOES NOT INVENT ONE. Provisioning still
 * creates no services on its own: seeding somebody else's menu is worse than an
 * empty catalogue, because a wrong price that looks deliberate gets charged to
 * a real customer and nobody re-checks a menu they did not type. What changes
 * here is only WHO can do the typing, since at onboarding the price list
 * usually arrives as a spreadsheet attached to an email, before the owner has
 * ever signed in.
 *
 * The same rule as the owner's own import applies: parse exactly, show the
 * rows, and write nothing until a person has confirmed the prices.
 * ------------------------------------------------------------------------
 */

/** The same blank spreadsheet the owner gets, to send a salon before they start. */
platformRoutes.get('/menu/template', async (_req, res) => {
  const buffer = await buildTemplate()
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  res.setHeader('Content-Disposition', 'attachment; filename="vylaura-menu-template.xlsx"')
  res.send(buffer)
})

/**
 * Reads an uploaded spreadsheet into a draft. Exact, no model involved.
 *
 * Deliberately NOT scoped to a franchise: nothing is written, and parsing is
 * the same operation whichever salon the file belongs to. The franchise is
 * named at commit time, where it matters.
 */
platformRoutes.post(
  '/menu/parse',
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

/**
 * Structures a PASTED price list with a model, into the same draft shape.
 *
 * CONVENIENCE, NOT ACCURACY, and the distinction matters more here than on the
 * owner's own screen. A model reading a menu is guessing at where a price ends
 * and a name begins; it is right most of the time and wrong quietly. The owner
 * checking their own prices spots a wrong one instantly. Somebody checking a
 * salon's prices for the first time has nothing to compare against.
 *
 * So it earns its place only because of what comes after it: nothing here
 * writes anything. The rows land in the same review table, every price is
 * editable, and the catalogue is written by the commit route below, after a
 * person has pressed Confirm. Pasting saves typing a hundred and fifty rows. It
 * does not remove the need to read them.
 */
platformRoutes.post(
  '/menu/paste',
  validate(z.object({ text: z.string().min(1).max(60_000) })),
  async (req, res) => {
    const draft = await draftFromText((req.body as { text: string }).text)
    ok(res, { ...draft, blocking: blockingProblems(draft.rows) })
  },
)

/** Whether the paste box can work on this server, or only the spreadsheet. */
platformRoutes.get('/menu/status', (_req, res) => {
  ok(res, {
    templateAvailable: true,
    pasteAvailable: aiIsConfigured(),
    note: aiIsConfigured()
      ? 'Both the spreadsheet and the paste box are available.'
      : 'Reading a pasted menu is not switched on. Use the spreadsheet template.',
  })
})

/**
 * Writes a reviewed draft into one salon's catalogue.
 *
 * The rows are the ones ON SCREEN after any corrections, re-validated here
 * because a draft returning from a browser is input like any other. The
 * franchise must exist and must not be suspended: importing into a salon
 * Vylaura has switched off would quietly undo the suspension's only purpose,
 * which is that nothing about that salon changes until it is settled.
 */
platformRoutes.post(
  '/franchises/:id/menu',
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
    const me = requirePlatform(req)
    const id = String(req.params.id)

    const target = await repo.findFranchise(id)
    if (!target) throw notFound('Franchise')
    if (target.suspendedAt) {
      throw new AppError(
        'BUSINESS_RULE',
        'This salon is suspended. Reactivate it before importing a menu.',
      )
    }

    const { rows } = req.body as {
      rows: {
        category: string; name: string; price: string
        gender: 'male' | 'female' | 'unisex'; isPriceVariable: boolean
      }[]
    }

    const result = await commitMenuDraft(id, rows)

    /*
     * Audited against the SALON, not against Vylaura, and naming who did it.
     * The owner has to be able to see that their catalogue was created for them
     * and by whom, otherwise a menu simply appears in their account one day.
     */
    await recordSystem(id, {
      job: `platform:${me.email}`,
      ip: req.ip ?? null,
      action: 'service.created',
      entity: 'service',
      details: {
        via: 'platform-onboarding',
        servicesCreated: result.servicesCreated,
        categoriesCreated: result.categoriesCreated,
        by: me.email,
      },
    })

    created(res, result)
  },
)

/** An extra Super Owner. The documented recovery path for a lost account. */
platformRoutes.post('/franchises/:id/owners', validate(adminSchema), async (req, res) => {
  const me = requirePlatform(req)
  const id = String(req.params.id)
  const body = req.body as z.infer<typeof adminSchema>
  const owner = await appointSuperOwner(id, body)

  await recordSystem(id, {
    job: `platform:${me.email}`,
    ip: req.ip ?? null,
    action: 'user.invited',
    entity: 'app_user',
    entityId: owner.id,
    details: { role: 'super_owner', email: owner.email, by: me.email },
  })

  created(res, owner)
})

/**
 * A branch's particulars, edited on the salon's behalf.
 *
 * Configuration only, and the branch code is deliberately absent: it is the
 * invoice-number prefix and every bill that branch has raised carries it.
 */
platformRoutes.patch(
  '/franchises/:id/branches/:branchId',
  validate(z.object({
    name: z.string().trim().min(1).max(120).optional(),
    address: z.string().trim().max(300).nullable().optional(),
    phone: z.string().trim().max(20).nullable().optional(),
  }).refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' })),
  async (req, res) => {
    const me = requirePlatform(req)
    const id = String(req.params.id)
    const branchId = String(req.params.branchId)

    const row = await repo.updateBranchDetails(id, branchId, req.body as {
      name?: string; address?: string | null; phone?: string | null
    })
    if (!row) throw notFound('Branch')

    await recordSystem(id, {
      job: `platform:${me.email}`,
      ip: req.ip ?? null,
      action: 'branch.updated',
      entity: 'branch',
      entityId: branchId,
      branchId,
      details: { fields: Object.keys(req.body as object), by: me.email },
    })

    ok(res, row)
  },
)

/**
 * CHANGES WHO SIGNS IN AS THE SALON'S OWNER.
 *
 * Exists because the address is the credential and addresses change: a typo at
 * onboarding, an owner moving to a different Google account, or a handover from
 * one owner to the next. Without this the only remedy is a hand-written UPDATE
 * against production.
 *
 * Two things happen together inside the repository and BOTH fail silently if
 * forgotten - the identity binding is cleared so the new Google account can
 * bind on first sign-in, and uniqueness is checked across the whole platform
 * rather than within this salon. See platform.repo.ts.
 *
 * Audited against the salon. Handing someone access to a business is exactly
 * the sort of act that has to be answerable later.
 */
platformRoutes.patch(
  '/franchises/:id/owners/:userId',
  validate(z.object({
    name: z.string().trim().min(1).max(120).optional(),
    email: z.string().trim().toLowerCase().email().max(255).optional(),
  }).refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' })),
  async (req, res) => {
    const me = requirePlatform(req)
    const id = String(req.params.id)
    const userId = String(req.params.userId)
    const body = req.body as { name?: string; email?: string }

    if (body.email !== undefined) {
      await assertNotPlatformAdministrator(body.email)
      const holder = await repo.emailHolder(body.email)
      /*
       * Refused WITHOUT naming who holds it. The holder may belong to another
       * salon entirely, and "already used by X at Y" would leak a person and a
       * business across a tenant boundary through an error message.
       */
      if (holder && holder.id !== userId) {
        throw new AppError('CONFLICT', 'That email address is already in use.')
      }
    }

    const row = await repo.updateFranchiseOwner(id, userId, body)
    if (!row) throw notFound('Owner')

    await recordSystem(id, {
      job: `platform:${me.email}`,
      ip: req.ip ?? null,
      action: 'user.updated',
      entity: 'app_user',
      entityId: userId,
      details: { fields: Object.keys(body), by: me.email },
    })

    ok(res, row)
  },
)

// ------------------------------------------------ WhatsApp marketing quota

/**
 * THE INCLUDED ALLOWANCE, AND WHO MAY CHANGE IT.
 *
 * Marketing messages cost real money at Meta and are billed on to the salon
 * beyond the included allowance. This setting used to sit among the branch
 * settings a salon edits itself, validated up to 100,000 - so the party paying
 * the overage could raise their own ceiling. That is not a limit.
 *
 * It lives here now. Nothing about how it is stored changed: it is still one
 * key in the branch settings blob, still defaulting to 300, so there was no
 * schema change to make.
 */

/**
 * Quota alongside usage this month, per branch.
 *
 * The month runs in SALON TIME (Asia/Kolkata), matching the boundary the send
 * path enforces. On UTC, everything sent between midnight and 05:30 IST on the
 * 1st would count against the month that just ended, and an administrator would
 * be reading a different number from the one that actually refused a send.
 */
platformRoutes.get('/franchises/:id/whatsapp-quota', async (req, res) => {
  requirePlatform(req)
  const id = String(req.params.id)

  if (!(await repo.findFranchise(id))) throw notFound('Franchise')

  ok(res, await repo.branchWhatsappQuotas(id, startOfMonth(new Date())))
})

/**
 * Raise or lower one branch's allowance.
 *
 * Zero is allowed and is not a mistake: it means no marketing at all, which is
 * the right state for a salon in a payment dispute. The ceiling is a sanity
 * bound on a typed figure, not a policy.
 */
platformRoutes.patch(
  '/franchises/:id/branches/:branchId/whatsapp-quota',
  validate(z.object({
    monthlyMarketingCap: z.number().int().min(0).max(100_000),
  })),
  async (req, res) => {
    const me = requirePlatform(req)
    const id = String(req.params.id)
    const branchId = String(req.params.branchId)
    const { monthlyMarketingCap } = req.body as { monthlyMarketingCap: number }

    const row = await repo.setBranchWhatsappQuota(id, branchId, monthlyMarketingCap)
    if (!row) throw notFound('Branch')

    /*
     * Audited against the SALON, naming the administrator who granted it.
     *
     * This is a commercial decision with a cost attached, and both sides should
     * be able to see who made it and when - the salon in its own audit trail,
     * and Vylaura when a bill is queried.
     */
    await recordSystem(id, {
      job: `platform:${me.email}`,
      ip: req.ip ?? null,
      action: 'branch.whatsapp_quota.updated',
      entity: 'branch',
      entityId: branchId,
      branchId,
      details: { monthlyMarketingCap, by: me.email },
    })

    ok(res, row)
  },
)

// ----------------------------------------------------------------- suspension

/**
 * Stops a franchise using the platform. Nothing is deleted.
 *
 * `authenticate` refuses every user of a suspended franchise, so it takes
 * effect on their next request, and lifting it restores everyone exactly as
 * they were. A billing dispute is not a reason to destroy a salon's records.
 */
platformRoutes.post('/franchises/:id/suspend', validate(suspendSchema), async (req, res) => {
  const me = requirePlatform(req)
  const id = String(req.params.id)
  const { reason } = req.body as z.infer<typeof suspendSchema>

  const row = await repo.setFranchiseSuspended(id, true, reason)
  if (!row) throw notFound('Franchise')

  await recordSystem(id, {
    job: `platform:${me.email}`,
    ip: req.ip ?? null,
    action: 'franchise.suspended',
    entity: 'franchise',
    entityId: id,
    details: { reason, by: me.email },
  })

  ok(res, { id: row.id, suspendedAt: row.suspendedAt, suspendedReason: row.suspendedReason })
})

platformRoutes.post('/franchises/:id/reactivate', async (req, res) => {
  const me = requirePlatform(req)
  const id = String(req.params.id)

  const row = await repo.setFranchiseSuspended(id, false, null)
  if (!row) throw notFound('Franchise')

  await recordSystem(id, {
    job: `platform:${me.email}`,
    ip: req.ip ?? null,
    action: 'franchise.reactivated',
    entity: 'franchise',
    entityId: id,
    details: { by: me.email },
  })

  ok(res, { id: row.id, suspendedAt: null })
})

// ------------------------------------------------------------ platform admins

platformRoutes.get('/admins', async (_req, res) => {
  ok(res, await repo.listPlatformAdmins())
})

platformRoutes.post('/admins', validate(adminSchema), async (req, res) => {
  requirePlatform(req)
  const body = req.body as z.infer<typeof adminSchema>
  created(res, await repo.createPlatformAdmin(body))
})

/**
 * Deactivating a platform admin.
 *
 * REFUSES TO REMOVE THE LAST ONE. With none left, nobody can provision a
 * franchise, appoint a Super Owner or lift a suspension, and the only way back
 * is a hand-written database insert - which is precisely the situation this
 * whole surface exists to replace. Nobody may deactivate themselves either,
 * for the same reason `assertNotSelf` exists on the tenant side.
 */
platformRoutes.post('/admins/:id/deactivate', async (req, res) => {
  const me = requirePlatform(req)
  const id = String(req.params.id)

  if (id === me.id) {
    throw notFound('Another administrator must do this, not you')
  }

  const remaining = await repo.countActivePlatformAdmins()
  if (remaining <= 1) {
    const { AppError } = await import('../../lib/errors.js')
    throw new AppError(
      'BUSINESS_RULE',
      'This is the only active administrator. Add another before removing this one.',
    )
  }

  const row = await repo.setPlatformAdminActive(id, false)
  if (!row) throw notFound('Administrator')
  ok(res, { id: row.id, isActive: row.isActive })
})

platformRoutes.post('/admins/:id/reactivate', async (req, res) => {
  requirePlatform(req)
  const row = await repo.setPlatformAdminActive(String(req.params.id), true)
  if (!row) throw notFound('Administrator')
  ok(res, { id: row.id, isActive: row.isActive })
})
