import { and, eq, isNull } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { branch } from '../../db/schema/index.js'

/**
 * Does this branch belong to this franchise?
 *
 * THIS IS A TENANT BOUNDARY CHECK, not a convenience lookup.
 *
 * `resolveBranchScope()` pins everybody except a Super Owner to their own
 * branch and refuses anything else. A Super Owner has no branch on their
 * token, so whatever they pass is taken at face value - and until this
 * existed, nothing checked that the branch they named was one of theirs. A
 * Super Owner of franchise A passing a branch id from franchise B had it
 * accepted, and several write paths would have used it: creating staff,
 * recording a purchase, even allocating an invoice number, which increments
 * the other franchise's counter.
 *
 * Reads were mostly safe because repo queries filter on franchiseId as well.
 * Writes were not. This closes the whole class at one point rather than
 * relying on every future repo to remember.
 */

/**
 * A branch cannot move between franchises - there is no code path that would
 * let it - so a positive answer is true forever and worth keeping. Negatives
 * are never cached, so a newly created branch is visible immediately.
 */
const confirmed = new Set<string>()

export async function branchInFranchise(
  franchiseId: string,
  branchId: string,
): Promise<boolean> {
  const key = `${franchiseId}:${branchId}`
  if (confirmed.has(key)) return true

  const rows = await db
    .select({ id: branch.id })
    .from(branch)
    .where(and(
      eq(branch.id, branchId),
      eq(branch.franchiseId, franchiseId),
      isNull(branch.deletedAt),
    ))
    .limit(1)

  if (rows.length === 0) return false

  confirmed.add(key)
  return true
}

/** Test seam. The cache is process-wide and would otherwise leak between tests. */
export function clearBranchCache() {
  confirmed.clear()
}
