import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { resolveBilledAt, resolveTender } from './billing.service.js'
import { localDateTime } from '../../lib/period.js'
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
 * A split that does not add up is a till that will not reconcile at close of
 * day, and the only moment it can still be fixed is while the customer is
 * standing at the counter. These tests are what make the refusal real.
 */
describe('split payment', () => {
  const total = '1000.00'

  it('accepts a cash + UPI split that sums to the bill', () => {
    const t = resolveTender({
      paymentSplit: { cash: '400.00', upi: '600.00', card: '0.00' },
      total,
    })
    assert.deepEqual(t.paymentSplit, { cash: '400.00', upi: '600.00', card: '0.00' })
  })

  it('sets paymentMethod to the LARGEST component', () => {
    // Every existing filter, report and dashboard groups on this one column.
    // A split bill has to remain visible through all of them.
    assert.equal(
      resolveTender({
        paymentSplit: { cash: '400.00', upi: '600.00', card: '0.00' }, total,
      }).paymentMethod,
      'upi',
    )
    assert.equal(
      resolveTender({
        paymentSplit: { cash: '700.00', upi: '300.00', card: '0.00' }, total,
      }).paymentMethod,
      'cash',
    )
  })

  it('handles a three-way split', () => {
    const t = resolveTender({
      paymentSplit: { cash: '200.00', upi: '300.00', card: '500.00' }, total,
    })
    assert.equal(t.paymentMethod, 'card')
    assert.deepEqual(t.paymentSplit, { cash: '200.00', upi: '300.00', card: '500.00' })
  })

  it('refuses a split that falls short, and says by how much', () => {
    assert.throws(
      () => resolveTender({
        paymentSplit: { cash: '400.00', upi: '500.00', card: '0.00' }, total,
      }),
      (err: AppError) => {
        assert.equal(err.code, 'BUSINESS_RULE')
        assert.match(err.message, /100\.00/)
        return true
      },
    )
  })

  it('refuses a split that overshoots', () => {
    assert.throws(
      () => resolveTender({
        paymentSplit: { cash: '400.00', upi: '700.00', card: '0.00' }, total,
      }),
      (err: AppError) => {
        assert.equal(err.code, 'BUSINESS_RULE')
        assert.match(err.message, /100\.00 more/)
        return true
      },
    )
  })

  it('catches a one-paisa mismatch', () => {
    // The whole point of integer paise. A float comparison would call this equal.
    assert.throws(() => resolveTender({
      paymentSplit: { cash: '333.33', upi: '333.33', card: '333.33' }, total: '1000.00',
    }), AppError)
  })

  it('collapses a "split" that only used one method back to a plain payment', () => {
    // Otherwise "how many bills were split" has a wrong answer, and the
    // register badges a normal cash bill as split.
    const t = resolveTender({
      paymentSplit: { cash: '1000.00', upi: '0.00', card: '0.00' }, total,
    })
    assert.equal(t.paymentSplit, null)
    assert.equal(t.paymentMethod, 'cash')
  })

  it('leaves a single-method bill exactly as it was', () => {
    const t = resolveTender({ paymentMethod: 'card', total })
    assert.equal(t.paymentMethod, 'card')
    assert.equal(t.paymentSplit, null)
  })

  it('refuses a bill with neither a method nor a split', () => {
    assert.throws(() => resolveTender({ total }), AppError)
  })
})

/**
 * Backdating moves money into a day that has already been counted. Who may do
 * it, and how far back, is a rule - not a UI affordance.
 */
describe('backdating a missed bill', () => {
  const now = new Date('2026-09-07T09:00:00.000Z') // 14:30 IST

  it('is a no-op when no date was given', () => {
    const { at, enteredAt } = resolveBilledAt(ctxFor('owner'), undefined, now)
    assert.equal(at, now)
    assert.equal(enteredAt, null, 'an ordinary bill is not marked as entered late')
  })

  for (const role of ['super_owner', 'owner', 'receptionist'] as const) {
    it(`allows ${role} to enter a missed bill`, () => {
      const { at, enteredAt } = resolveBilledAt(
        ctxFor(role), { date: '2026-09-02', time: '14:30' }, now,
      )
      assert.equal(at.toISOString(), '2026-09-02T09:00:00.000Z')
      assert.equal(enteredAt, now, 'the real keying-in time is kept alongside')
    })
  }

  it('refuses Staff', () => {
    assert.throws(
      () => resolveBilledAt(ctxFor('staff'), { date: '2026-09-02', time: '14:30' }, now),
      (err: AppError) => {
        assert.equal(err.code, 'FORBIDDEN')
        return true
      },
    )
  })

  it('reads the time as SALON local, not UTC', () => {
    // 14:30 in the salon is 09:00 UTC. Read as UTC it would land at 20:00
    // local - in the wrong day's takings for a late-evening bill, and always
    // in the wrong hour for an off-peak discount window.
    const { at } = resolveBilledAt(ctxFor('owner'), { date: '2026-09-02', time: '14:30' }, now)
    assert.equal(at.getTime(), localDateTime('2026-09-02', '14:30').getTime())
  })

  it('refuses a date in the future', () => {
    assert.throws(
      () => resolveBilledAt(ctxFor('owner'), { date: '2026-09-08', time: '10:00' }, now),
      (err: AppError) => {
        assert.match(err.message, /future/)
        return true
      },
    )
  })

  it('tolerates a few minutes of clock skew', () => {
    // The owner's laptop running two minutes fast must not refuse "today, now".
    assert.doesNotThrow(
      () => resolveBilledAt(ctxFor('owner'), { date: '2026-09-07', time: '14:32' }, now),
    )
  })

  it('accepts a date years back - there is no limit, by decision', () => {
    /*
     * A cap used to live here and was removed on the client's instruction. A
     * salon working through a backlog must be able to enter the oldest bill in
     * it; told the date is too old, the owner enters it as TODAY instead,
     * which puts the money in the wrong day and is the exact failure this
     * feature exists to prevent. See resolveBilledAt.
     */
    assert.doesNotThrow(
      () => resolveBilledAt(ctxFor('owner'), { date: '2015-09-02', time: '14:30' }, now),
    )
  })

  it('allows a bill from a month that has already closed', () => {
    // The client's decision: commission is tracked month by month and the
    // owner pays by hand, so a missed bill belongs in the month it happened.
    assert.doesNotThrow(
      () => resolveBilledAt(ctxFor('owner'), { date: '2026-08-14', time: '11:00' }, now),
    )
  })
})
