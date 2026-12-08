import type { NextFunction, Request, Response } from 'express'
import { AppError } from '../lib/errors.js'
import { requireCtx } from '../lib/context.js'
import { branchInFranchise } from '../modules/branch/branch.repo.js'

/**
 * EVERY `branchId` THAT ARRIVES FROM A CLIENT IS CHECKED HERE.
 *
 * Layer 2.5 of the isolation stack: auth -> RBAC -> THIS -> repo scoping.
 *
 * `resolveBranchScope()` refuses a branch that is not their own for an Owner,
 * a Receptionist or a Staff member, because their token names exactly one
 * branch. A SUPER OWNER's token names none, so their `?branchId=` was taken on
 * trust - and nothing anywhere verified it belonged to their franchise.
 *
 * Most reads survived that because repo queries filter on franchiseId too, and
 * a foreign branch simply matched nothing. Writes did not: creating staff,
 * recording a stock purchase, selling a membership and allocating an invoice
 * number all take the branch id straight through, and the last of those
 * increments a counter belonging to somebody else's franchise.
 *
 * Checking it once, here, is what makes that impossible - rather than hoping
 * every future repo function remembers to.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Reads it from wherever the contract puts it: query for most, body for billing. */
function requestedBranchIds(req: Request): string[] {
  const found: unknown[] = []

  const query = req.query as Record<string, unknown> | undefined
  if (query && 'branchId' in query) found.push(query.branchId)

  const body = req.body as Record<string, unknown> | undefined
  if (body && typeof body === 'object' && 'branchId' in body) found.push(body.branchId)

  return found.filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  )
}

export async function verifyBranchScope(
  req: Request,
  _res: Response,
  next: NextFunction,
) {
  const requested = requestedBranchIds(req)
  if (requested.length === 0) return next()

  const ctx = requireCtx(req)

  for (const branchId of requested) {
    /*
     * Malformed input is refused before it reaches Postgres. A non-uuid in a
     * ::uuid comparison raises a driver error, which the error handler would
     * report as an internal fault rather than as the bad request it is.
     */
    if (!UUID.test(branchId)) {
      throw new AppError('VALIDATION_FAILED', 'That is not a valid branch.', {
        field: 'branchId',
      })
    }

    if (!(await branchInFranchise(ctx.franchiseId, branchId))) {
      // Deliberately identical to the message a wrong-branch request already
      // gets, so this cannot be used to probe which branch ids exist.
      throw new AppError('WRONG_BRANCH', 'That branch is not yours.')
    }
  }

  next()
}
