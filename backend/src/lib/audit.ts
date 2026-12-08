import type { Request } from 'express'
import { requireCtx } from './context.js'
import { record, type AuditEntry } from '../modules/audit/audit.repo.js'

/**
 * Records a sensitive action from inside a route handler.
 *
 * Lives at the ROUTE layer on purpose. The request is the only place the
 * caller's IP exists, and putting the call here keeps the service layer a pure
 * description of the business rule rather than something that also has to
 * remember to write a log line.
 *
 * NOT AWAITED BY DESIGN AT THE CALL SITES that sit in a customer's way: the
 * entry is written on a promise nobody blocks on, and record() swallows its own
 * failures. An audit write must never be the reason a bill is refused.
 */
export function audit(req: Request, entry: AuditEntry): void {
  const ctx = req.ctx
  if (!ctx) return

  void record(ctx, { ...entry, ip: entry.ip ?? req.ip ?? null })
}

/** For the few places that genuinely want to wait, such as a test. */
export async function auditAndWait(req: Request, entry: AuditEntry): Promise<void> {
  await record(requireCtx(req), { ...entry, ip: entry.ip ?? req.ip ?? null })
}
