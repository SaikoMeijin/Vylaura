import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { addDaysLocal, todayLocal } from '../../lib/period.js'

/**
 * Membership validity windows.
 *
 * Every tier runs a fixed number of DAYS - 60 - which is simpler than the old
 * month model and has no month-length clamping to get wrong. What it does have
 * is month and year rollover, and the salon-vs-UTC date question, and both are
 * money: the end date decides when someone stops being able to redeem a
 * haircut they have already paid for.
 */
describe('membership end dates - 60 day windows', () => {
  const at = (iso: string) => new Date(iso)

  it('runs 60 days from the purchase date', () => {
    assert.equal(addDaysLocal('2026-08-31', 60), '2026-10-30')
    assert.equal(addDaysLocal('2026-01-01', 60), '2026-03-02')
  })

  it('rolls over a month boundary', () => {
    assert.equal(addDaysLocal('2026-08-29', 60), '2026-10-28')
    assert.equal(addDaysLocal('2026-04-30', 1), '2026-05-01')
  })

  it('rolls over a year boundary', () => {
    assert.equal(addDaysLocal('2026-12-15', 60), '2027-02-13')
    assert.equal(addDaysLocal('2026-12-31', 1), '2027-01-01')
  })

  it('counts February correctly, leap year or not', () => {
    // 2028 is a leap year, 2026 is not - so the same window lands a day apart.
    assert.equal(addDaysLocal('2028-01-01', 60), '2028-03-01')
    assert.equal(addDaysLocal('2026-01-01', 60), '2026-03-02')
  })

  it('uses the SALON date, not the UTC date', () => {
    // 20:00Z is already 01:30 on the following day in IST. A membership sold
    // then must run from the date printed on the customer's receipt, or they
    // lose a day they paid for.
    assert.equal(todayLocal(at('2026-08-29T20:00:00Z')), '2026-08-30')
    assert.equal(todayLocal(at('2026-08-29T06:00:00Z')), '2026-08-29')
  })

  it('the whole sale is computed in salon time, end to end', () => {
    const soldAt = at('2026-12-31T19:00:00Z') // 00:30 on 1 Jan in IST
    const start = todayLocal(soldAt)
    assert.equal(start, '2027-01-01')
    assert.equal(addDaysLocal(start, 60), '2027-03-02')
  })
})
