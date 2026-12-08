import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { assertMayRemoveDiscounts, assertSingleDiscount } from './billing.service.js'
import type { Ctx, Role } from '../../lib/context.js'
import { AppError } from '../../lib/errors.js'

const ctxFor = (role: Role): Ctx => ({
  userId: 'u1',
  franchiseId: 'f1',
  branchId: 'b1',
  role,
  email: 'x@example.com',
  staffId: null,
})

/**
 * From the access matrix: Discount Control is granted to Super Owner, Owner and
 * Receptionist - the receptionist is the final authority at the counter - and
 * denied to Staff.
 *
 * The permission strings in /auth/me only hide buttons. This is the check that
 * actually holds, and these tests are what stop it being quietly dropped.
 */
describe('discount removal authority', () => {
  for (const role of ['super_owner', 'owner', 'receptionist'] as const) {
    it(`allows ${role} to remove a discount`, () => {
      assert.doesNotThrow(() => assertMayRemoveDiscounts(ctxFor(role), ['rule-1']))
    })
  }

  it('blocks staff from removing a discount', () => {
    assert.throws(
      () => assertMayRemoveDiscounts(ctxFor('staff'), ['rule-1']),
      (err: unknown) => err instanceof AppError && err.code === 'FORBIDDEN',
    )
  })

  it('lets staff bill normally when they remove nothing', () => {
    assert.doesNotThrow(() => assertMayRemoveDiscounts(ctxFor('staff'), []))
  })
})

/**
 * ONE RULE DISCOUNT PER BILL.
 *
 * A salon may have an off-peak window and a seasonal offer live at the same
 * instant. The customer gets one of them, and the receptionist chooses which.
 *
 * The pricing engine can still stack - that is what makes its 100% cap
 * provable - so this assertion is the only thing standing between two live
 * offers and a bill discounted twice. It is the backstop for a client that
 * ignores the rule, exactly like the authority check above.
 */
describe('only one discount rule may apply to a bill', () => {
  const offPeak = { id: 'r1', name: 'Afternoon Off-Peak', percentOff: '15.00' }
  const seasonal = { id: 'r2', name: 'Diwali', percentOff: '10.00' }

  it('refuses a basket that leaves two applicable rules on', () => {
    assert.throws(
      () => assertSingleDiscount([offPeak, seasonal], []),
      (err: unknown) => err instanceof AppError && err.code === 'BUSINESS_RULE',
    )
  })

  it('names the offending rules, so the UI can say which to take off', () => {
    try {
      assertSingleDiscount([offPeak, seasonal], [])
      assert.fail('expected a BUSINESS_RULE error')
    } catch (err) {
      const details = (err as AppError).details as {
        applied: { ruleId: string; name: string }[]
      }
      assert.deepEqual(details.applied.map((r) => r.ruleId), ['r1', 'r2'])
      assert.deepEqual(details.applied.map((r) => r.name), ['Afternoon Off-Peak', 'Diwali'])
    }
  })

  it('allows two live rules when the receptionist has switched one off', () => {
    assert.doesNotThrow(() => assertSingleDiscount([offPeak, seasonal], ['r2']))
  })

  it('allows every rule to be switched off - discounts are opt-in', () => {
    assert.doesNotThrow(() => assertSingleDiscount([offPeak, seasonal], ['r1', 'r2']))
  })

  it('allows a single live rule with nothing removed', () => {
    assert.doesNotThrow(() => assertSingleDiscount([offPeak], []))
  })

  it('allows a bill with no rules at all', () => {
    assert.doesNotThrow(() => assertSingleDiscount([], []))
  })
})
