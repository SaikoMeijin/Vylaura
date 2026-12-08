import { Router } from 'express'
import { requireCtx } from '../../lib/context.js'
import { ok, created, paginated } from '../../lib/respond.js'
import { validate } from '../../middleware/validate.js'
import { requireOwner, requireRole } from '../../middleware/rbac.js'
import {
  createCustomerSchema, eraseCustomerSchema, listCustomersSchema, lookupSchema,
  marketingConsentSchema, updateCustomerSchema,
  type ListCustomersQuery,
} from './customer.schema.js'
import * as customers from './customer.service.js'
import { audit, auditAndWait } from '../../lib/audit.js'
import { eraseCustomer } from '../../jobs/retention.js'
import { recordSignal } from '../../middleware/security-monitor.js'

export const customerRoutes = Router()

/** Receptionists need customers; Staff do not (see the access matrix). */
const canView = requireRole('super_owner', 'owner', 'receptionist')

customerRoutes.get('/', canView, validate(listCustomersSchema, 'query'), async (req, res) => {
  const ctx = requireCtx(req)
  const q = req.query as unknown as ListCustomersQuery
  const { rows, total } = await customers.list(ctx, q)
  paginated(res, rows, { page: q.page, pageSize: q.pageSize, total })
})

customerRoutes.get('/stats', canView, async (req, res) => {
  ok(res, await customers.stats(requireCtx(req)))
})

/**
 * The billing screen's phone search. A 404 is the expected path for a new
 * walk-in - it is what opens the inline quick-add form.
 */
customerRoutes.get('/lookup', canView, validate(lookupSchema, 'query'), async (req, res) => {
  const ctx = requireCtx(req)
  ok(res, await customers.lookup(ctx, String((req.query as { phone: string }).phone)))
})

customerRoutes.get('/:id', canView, async (req, res) => {
  ok(res, await customers.getById(requireCtx(req), String(req.params.id)))
})

customerRoutes.post('/', canView, validate(createCustomerSchema), async (req, res) => {
  const row = await customers.create(requireCtx(req), req.body)
  audit(req, { action: 'customer.created', entity: 'customer', entityId: row.id })
  created(res, row)
})

customerRoutes.patch('/:id', canView, validate(updateCustomerSchema), async (req, res) => {
  const row = await customers.update(requireCtx(req), String(req.params.id), req.body)
  // WHICH fields, never their values - see 'customer.corrected' in audit.repo.ts.
  audit(req, {
    action: 'customer.corrected',
    entity: 'customer',
    entityId: row.id,
    details: { fields: Object.keys(req.body as object) },
  })
  ok(res, row)
})

/**
 * ------------------------------------------------------------------------
 * DATA PRINCIPAL RIGHTS
 *
 * A person can ask what a business holds about them, ask for it to be
 * corrected, and ask for it to be erased. Correction is the PATCH above.
 * The other two are here.
 *
 * OWNER AND ABOVE, not receptionist. These are not counter operations: the
 * export is every bill and message a person ever had in one response, and
 * erasure cannot be undone. A receptionist can already read and correct a
 * customer, which is the right they will actually be asked to exercise at the
 * desk.
 *
 * IDENTITY IS VERIFIED OFF-SYSTEM. Customers have no login here, so the person
 * asking is confirmed by a human before any of this is called. That boundary is
 * real and is documented rather than papered over - see docs/runbooks.md,
 * Runbook 3.
 * ------------------------------------------------------------------------
 */

/**
 * Everything held about one person, for an access request.
 *
 * Audited as a data-access event. This is the single largest disclosure of one
 * customer's personal data the system can make - every bill, every membership,
 * every message - so who took it and when is worth keeping.
 */
customerRoutes.get('/:id/export', requireOwner, async (req, res) => {
  const ctx = requireCtx(req)
  const id = String(req.params.id)
  const data = await customers.exportForSubject(ctx, id)

  audit(req, {
    action: 'customer.exported',
    entity: 'customer',
    entityId: id,
    details: {
      invoices: data.invoices.length,
      memberships: data.memberships.length,
      messages: data.whatsappMessages.length,
    },
  })

  // A run of these is one account reading out the customer base one person at
  // a time, which no genuine rights request looks like.
  recordSignal(req, 'bulk_export')

  ok(res, data)
})

/**
 * Withdraws or restores consent to marketing.
 *
 * Receptionists can set this: "stop texting me" is said at the counter, and
 * making somebody find an owner to honour it is how it ends up not honoured.
 */
customerRoutes.post(
  '/:id/marketing-consent',
  canView,
  validate(marketingConsentSchema),
  async (req, res) => {
    const ctx = requireCtx(req)
    const id = String(req.params.id)
    const { status, source } = req.body as {
      status: 'opted_in' | 'opted_out'
      source: string
    }
    const row = await customers.setMarketingConsent(ctx, id, status, source)

    audit(req, {
      action: status === 'opted_out'
        ? 'customer.marketing_opt_out'
        : 'customer.marketing_opt_in',
      entity: 'customer',
      entityId: id,
      details: { source },
    })

    ok(res, row)
  },
)

/**
 * Erasure on request.
 *
 * AWAITED, unlike every other audit call in this codebase. The usual rule is
 * that an audit write must never be the reason a bill is refused, so entries
 * are written on a promise nobody blocks on. This one is the exception: the
 * action is irreversible and the entry is the only remaining record that it was
 * asked for, so it is worth failing the request over.
 */
customerRoutes.post(
  '/:id/erase',
  requireOwner,
  validate(eraseCustomerSchema),
  async (req, res) => {
    const ctx = requireCtx(req)
    const id = String(req.params.id)
    const { reason } = req.body as { reason: string }

    await auditAndWait(req, {
      action: 'customer.erasure_requested',
      entity: 'customer',
      entityId: id,
      details: { reason },
    })

    const row = await eraseCustomer(ctx, id, reason)
    if (!row) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Customer not found' } })
      return
    }

    ok(res, { id: row.id, anonymisedAt: row.anonymisedAt })
  },
)
