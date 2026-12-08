import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { isUniqueViolation } from './errors.js'

/**
 * THE PG ERROR IS NESTED.
 *
 * Four call sites checked `err.code === '23505'` directly and every one was
 * dead code: Drizzle wraps a failed statement in its own Error and hangs the
 * driver's error off `cause`, so `code` on the thing that is actually thrown
 * is undefined. The visible symptom was a duplicate category name, a duplicate
 * branch code and the billing idempotency race all reaching the user as a raw
 * 500 reading "Failed query: insert into ...", instead of the clean 409 each
 * had a written message for.
 *
 * The shape below is the real one, taken from a duplicate insert against the
 * development database.
 */

/** What Drizzle actually throws - the wrapper carries no code of its own. */
function drizzleWrapped(pg: object): Error {
  const err = new Error('Failed query: insert into "service_category" ...')
  ;(err as Error & { cause?: unknown }).cause = pg
  return err
}

describe('isUniqueViolation', () => {
  it('sees through the Drizzle wrapper to the nested pg error', () => {
    const err = drizzleWrapped({
      code: '23505',
      constraint_name: 'service_category_name_uq',
    })

    assert.equal(
      isUniqueViolation(err), true,
      'this is the case that was silently false and cost four 409s',
    )
  })

  it('matches a named constraint through the wrapper', () => {
    const err = drizzleWrapped({
      code: '23505',
      constraint_name: 'invoice_idempotency_uq',
    })

    assert.equal(isUniqueViolation(err, 'invoice_idempotency_uq'), true)
    assert.equal(
      isUniqueViolation(err, 'service_category_name_uq'), false,
      'a different constraint must not match - billing decides what to retry on it',
    )
  })

  it('still handles an unwrapped driver error', () => {
    // Not every path wraps. Reading the top level has to keep working.
    assert.equal(
      isUniqueViolation({ code: '23505', constraint: 'branch_code_uq' }),
      true,
    )
  })

  it('finds it however deep a transaction nests it', () => {
    const err = drizzleWrapped(drizzleWrapped({ code: '23505' }))
    assert.equal(isUniqueViolation(err), true)
  })

  it('is false for anything that is not a unique violation', () => {
    // 23503 is a foreign-key violation. Treating it as a duplicate would tell
    // somebody a name is taken when the real problem is a missing row.
    assert.equal(isUniqueViolation(drizzleWrapped({ code: '23503' })), false)
    assert.equal(isUniqueViolation(new Error('boom')), false)
    assert.equal(isUniqueViolation(null), false)
    assert.equal(isUniqueViolation(undefined), false)
  })

  it('terminates on a self-referencing cause', () => {
    const err = new Error('loop') as Error & { cause?: unknown }
    err.cause = err
    assert.equal(isUniqueViolation(err), false)
  })
})
