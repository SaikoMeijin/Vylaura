import { Router } from 'express'
import { requireCtx } from '../../lib/context.js'
import { AppError } from '../../lib/errors.js'
import { created, ok, paginated } from '../../lib/respond.js'
import { validate } from '../../middleware/validate.js'
import { requireBilling, requireOwner, requireRole } from '../../middleware/rbac.js'
import {
  createInvoiceSchema, listInvoicesSchema, quoteSchema, voidInvoiceSchema,
} from './billing.schema.js'
import * as billing from './billing.service.js'
import { audit } from '../../lib/audit.js'

export const billingRoutes = Router()

/**
 * POST /billing/quote
 * Prices a basket without saving anything. The billing screen calls this on
 * every change so the Bill Summary stays live - and so discount logic lives in
 * exactly one place instead of being reimplemented in the frontend.
 */
billingRoutes.post('/quote', requireBilling, validate(quoteSchema), async (req, res) => {
  const ctx = requireCtx(req)
  ok(res, await billing.quote(ctx, req.body))
})

/**
 * POST /billing/invoices
 * Requires an Idempotency-Key header. Replaying the same key returns the
 * original invoice with 200 rather than creating a second one.
 */
billingRoutes.post('/invoices', requireBilling, validate(createInvoiceSchema), async (req, res) => {
  const ctx = requireCtx(req)
  const key = req.header('Idempotency-Key')

  if (!key) {
    throw new AppError(
      'VALIDATION_FAILED',
      'Missing Idempotency-Key header.',
      { hint: 'Generate a UUID per bill attempt and reuse it if you retry.' },
    )
  }

  const result = await billing.createInvoice(ctx, req.body, key)

  // Only a genuinely new bill is recorded. A replay is the SAME bill coming
  // back, and logging it twice would make one sale look like two.
  if (!result.replayed) {
    audit(req, {
      action: 'invoice.created',
      entity: 'invoice',
      entityId: result.invoice.id,
      branchId: result.invoice.branchId,
      details: {
        invoiceNumber: result.invoice.invoiceNumber,
        total: result.invoice.totalAmount,
        paymentMethod: result.invoice.paymentMethod,
        paymentSplit: result.invoice.paymentSplit,
        /*
         * A bill entered after the fact is the one an owner will want to find
         * again, so the entry says both when it was keyed and what date it was
         * given. Absent on an ordinary bill rather than logged as false, so a
         * search for backdated entries returns only the real ones.
         */
        ...(result.invoice.enteredAt
          ? { backdatedTo: result.invoice.createdAt, enteredAt: result.invoice.enteredAt }
          : {}),
      },
    })
  }

  const payload = {
    id: result.invoice.id,
    invoiceNumber: result.invoice.invoiceNumber,
    total: result.invoice.totalAmount,
    paymentMethod: result.invoice.paymentMethod,
    paymentSplit: result.invoice.paymentSplit,
    createdAt: result.invoice.createdAt,
    /** Non-null when this was a missed bill entered later. */
    enteredAt: result.invoice.enteredAt,
    // A backdated bill deliberately sends nothing - see createInvoice().
    whatsappQueued: Boolean(result.invoice.customerId) && !result.invoice.enteredAt,
    pdfUrl: `/api/v1/billing/invoices/${result.invoice.id}/pdf`,
  }

  // 200 on replay, 201 on a genuinely new bill.
  if (result.replayed) ok(res, payload)
  else created(res, payload)
})

/**
 * The invoice register. NOT open to Staff.
 *
 * The client's decision: a staff member does not see the register at all -
 * neither bills they rang up nor bills they worked on. Removing
 * invoice.view_own from their permission set hides the nav item; this is what
 * actually refuses the request.
 *
 * `?staffId=` stays, and is for Owners: "show me everything Ramesh worked on".
 */
const canViewRegister = requireRole('super_owner', 'owner', 'receptionist')

billingRoutes.get('/invoices', canViewRegister, validate(listInvoicesSchema, 'query'), async (req, res) => {
  const ctx = requireCtx(req)
  const q = req.query as unknown as import('./billing.schema.js').ListInvoicesQuery
  const { rows, total } = await billing.listInvoices(ctx, q)
  paginated(res, rows, { page: q.page, pageSize: q.pageSize, total })
})

billingRoutes.get('/invoices/:id', canViewRegister, async (req, res) => {
  const ctx = requireCtx(req)
  ok(res, await billing.getInvoice(ctx, String(req.params.id)))
})

/**
 * Streams the bill as a PDF. Generated on demand - a salon bill is one page and
 * regenerating costs nothing, so there is no stored file to go stale.
 *
 * Open to Staff, unlike the rest of the register: someone who rang up a bill
 * has to be able to hand the customer their receipt. The repo scopes this to
 * invoices they created, so it is a print button, not a back door - a 404
 * comes back for anyone else's bill.
 */
billingRoutes.get('/invoices/:id/pdf', requireBilling, async (req, res) => {
  const ctx = requireCtx(req)
  const { filename, doc } = await billing.invoicePdf(ctx, String(req.params.id))

  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`)
  doc.pipe(res)
})

/** Owner+ only. Reverses stock, customer counters, and staff performance. */
billingRoutes.post('/invoices/:id/void', requireOwner, validate(voidInvoiceSchema), async (req, res) => {
  const ctx = requireCtx(req)
  const voided = await billing.voidInvoice(ctx, String(req.params.id), req.body.reason)

  /*
   * The reversal that reaches furthest: stock, customer counters, staff
   * performance and membership benefits all move. "Who voided this and why"
   * is the first question asked when a month does not reconcile.
   */
  audit(req, {
    action: 'invoice.voided',
    entity: 'invoice',
    entityId: voided.id,
    branchId: voided.branchId,
    details: {
      invoiceNumber: voided.invoiceNumber,
      total: voided.totalAmount,
      reason: voided.voidReason,
    },
  })

  ok(res, voided)
})
