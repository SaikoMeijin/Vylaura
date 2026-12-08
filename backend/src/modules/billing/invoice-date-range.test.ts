import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { addDaysLocal, localDayStart } from '../../lib/period.js'

/**
 * The invoice date filter.
 *
 * A date picker hands back a bare calendar day, and the person choosing it
 * means the WHOLE of that day in the salon. Reading it as UTC midnight put the
 * boundary at 05:30 IST, so picking "to: 1 September" quietly stopped partway
 * through 31 August - every bill rung up after half past five on the last day
 * of the range simply vanished from the register.
 */
describe('invoice date range - salon-local, inclusive of the end day', () => {
  const range = (from: string, to: string) => ({
    from: localDayStart(from),
    // Exclusive upper bound: the start of the day after the one chosen.
    to: localDayStart(addDaysLocal(to, 1)),
  })

  it('starts at local midnight, which is 18:30 UTC the day before', () => {
    assert.equal(
      localDayStart('2026-09-01').toISOString(),
      '2026-08-31T18:30:00.000Z',
    )
  })

  it('THE BUG: a bill late on the end day is inside the range', () => {
    const { from, to } = range('2026-08-31', '2026-08-31')
    // 22:03 IST on the 31st - one of the real bills that went missing.
    const bill = new Date('2026-08-31T16:33:44.000Z')
    assert.ok(bill >= from && bill < to, 'late bill on the end day must be included')
  })

  it('a single day covers exactly that day and nothing either side', () => {
    const { from, to } = range('2026-08-31', '2026-08-31')

    const justBefore = new Date('2026-08-30T18:29:59.000Z') // 23:59:59 IST 30th
    const firstMoment = new Date('2026-08-30T18:30:00.000Z') // 00:00 IST 31st
    const lastMoment = new Date('2026-08-31T18:29:59.000Z') // 23:59:59 IST 31st
    const nextDay = new Date('2026-08-31T18:30:00.000Z') // 00:00 IST 1 Sept

    assert.ok(!(justBefore >= from), 'the 30th is out')
    assert.ok(firstMoment >= from && firstMoment < to, 'midnight on the 31st is in')
    assert.ok(lastMoment >= from && lastMoment < to, 'the last minute of the 31st is in')
    assert.ok(!(nextDay < to), 'the 1st is out')
  })

  it('picking 1 September includes the 1st, not just up to it', () => {
    const { to } = range('2026-08-01', '2026-09-01')
    const onTheFirst = new Date('2026-09-01T12:00:00.000Z') // 17:30 IST 1 Sept
    assert.ok(onTheFirst < to)
  })

  it('rolls across a month boundary correctly', () => {
    assert.equal(addDaysLocal('2026-08-31', 1), '2026-09-01')
    assert.equal(addDaysLocal('2026-12-31', 1), '2027-01-01')
  })
})
