import { Router } from 'express'
import type { RequestHandler } from 'express'
import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { franchise } from '../../db/schema/index.js'
import { requireCtx } from '../../lib/context.js'
import { ok } from '../../lib/respond.js'
import { validate } from '../../middleware/validate.js'
import { requireOwner, requireSuperOwner } from '../../middleware/rbac.js'
import * as reports from './reports.service.js'
import type { ReportKind } from './reports.service.js'
import { toExcel, toPdf, type ReportData } from './reports.export.js'
import { audit } from '../../lib/audit.js'
import { recordSignal } from '../../middleware/security-monitor.js'

/** Reports are Owner+; anything spanning branches is Super Owner only. */
export const reportRoutes = Router()
reportRoutes.use(requireOwner)

const querySchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  branchId: z.string().uuid().optional(),
  /** json for the screen, xlsx for the accountant, pdf for sending on. */
  format: z.enum(['json', 'xlsx', 'pdf']).default('json'),
})

type ReportQuery = z.infer<typeof querySchema>

type Builder = (
  ctx: ReturnType<typeof requireCtx>,
  query: { year?: number; month?: number; branchId?: string },
) => Promise<unknown>

/**
 * Every report, in the order an owner should read them.
 *
 * The Executive Summary leads because it is the one that answers "how is the
 * business doing" without the reader having to open the other nine.
 */
const BUILDERS: Record<ReportKind, Builder> = {
  executive: reports.executive,
  revenue: reports.revenue,
  services: reports.services,
  staff: reports.staff,
  customers: reports.customers,
  inventory: reports.inventoryReport,
  memberships: reports.memberships,
  branches: reports.branches,
  franchise: reports.franchise,
  experience: reports.experience,
}

/**
 * Reports that span the whole chain rather than one branch.
 *
 * An Owner is pinned to their own branch, so a side-by-side comparison would
 * either be a table of one row or a way to read another branch's numbers.
 */
const SUPER_OWNER_ONLY = new Set<ReportKind>(['branches', 'franchise'])

function slug(kind: string, label: string) {
  return `${kind}-${label.toLowerCase().replace(/\s+/g, '-')}`
}

async function franchiseName(franchiseId: string) {
  const rows = await db.select({ name: franchise.name })
    .from(franchise).where(and(eq(franchise.id, franchiseId))).limit(1)
  return rows[0]?.name ?? 'Salon'
}

/**
 * One handler for all ten. The only thing that differs between reports is
 * which builder runs, so the streaming, naming and format switch live once.
 */
function handler(kind: ReportKind): RequestHandler {
  return async (req, res) => {
    const ctx = requireCtx(req)
    const q = req.query as unknown as ReportQuery
    const data = await BUILDERS[kind](ctx, q) as ReportData
    const { label } = data

    /*
      * A file leaving the system is a data-access event, not just a read.
      * Customer names, phone numbers and spend all travel in these exports, so
      * who took what and when is worth keeping.
      */
    if (q.format !== 'json') {
      audit(req, {
        action: 'report.exported',
        entity: 'report',
        details: { report: kind, format: q.format, period: label },
      })
      /*
       * And counted as a detection signal, which is a different question from
       * the audit entry. The audit says one export happened; this notices that
       * a lot of them just happened, which is what exfiltration looks like from
       * inside a legitimate account.
       */
      recordSignal(req, 'bulk_export')
    }

    if (q.format === 'xlsx') {
      const buffer = await toExcel(kind, label, data)
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      res.setHeader('Content-Disposition', `attachment; filename="${slug(kind, label)}.xlsx"`)
      res.send(buffer)
      return
    }

    if (q.format === 'pdf') {
      const doc = toPdf(kind, label, await franchiseName(ctx.franchiseId), data)
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Content-Disposition', `inline; filename="${slug(kind, label)}.pdf"`)
      doc.pipe(res)
      return
    }

    ok(res, data)
  }
}

for (const kind of Object.keys(BUILDERS) as ReportKind[]) {
  const guards = SUPER_OWNER_ONLY.has(kind) ? [requireSuperOwner] : []
  reportRoutes.get(
    `/${kind}`,
    ...guards,
    validate(querySchema, 'query'),
    handler(kind),
  )
}
