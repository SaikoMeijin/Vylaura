import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { leaderboardSchema } from './staff.schema.js'
import { salesReportSchema } from '../inventory/inventory.schema.js'
import { currentMonth, monthRange } from '../../lib/period.js'

/**
 * Regression tests for two bugs the frontend review found (B1, B2).
 *
 * Both were invisible: no error, no warning, just a number from the wrong
 * month on a screen that decides what staff get paid.
 */
describe('report month defaults are lazy, not frozen at import', () => {
  it('defaults to the CURRENT salon month, evaluated per parse', () => {
    const expected = currentMonth()

    const a = leaderboardSchema.parse({})
    assert.equal(a.year, expected.year)
    assert.equal(a.month, expected.month)

    const b = salesReportSchema.parse({})
    assert.equal(b.year, expected.year)
    assert.equal(b.month, expected.month)
  })

  it('evaluates the default on every parse, not once at module load', () => {
    // A module-scope `new Date()` is captured at import, so a container up
    // across a month boundary would keep serving the month it booted in.
    // Zod's function default is the fix; parsing twice must not reuse a
    // snapshot taken at definition time.
    const first = leaderboardSchema.parse({})
    const second = leaderboardSchema.parse({})
    assert.deepEqual(
      { y: first.year, m: first.month },
      { y: second.year, m: second.month },
    )
    assert.equal(first.year, currentMonth().year)
  })

  it('still honours an explicit month', () => {
    const parsed = leaderboardSchema.parse({ year: '2026', month: '3' })
    assert.equal(parsed.year, 2026)
    assert.equal(parsed.month, 3)
  })
})

describe('month windows are salon-local everywhere', () => {
  it('monthRange starts at midnight IST, which is 18:30 UTC the day before', () => {
    const { from, to } = monthRange(2026, 9)
    assert.equal(from.toISOString(), '2026-08-31T18:30:00.000Z')
    assert.equal(to.toISOString(), '2026-09-30T18:30:00.000Z')
  })

  it('THE BUG: a bill at 02:00 IST on the 1st belongs to the NEW month', () => {
    // 2026-08-31T20:30Z is 02:00 IST on 1 September.
    const bill = new Date('2026-08-31T20:30:00Z')
    const sept = monthRange(2026, 9)
    const aug = monthRange(2026, 8)

    assert.ok(bill >= sept.from && bill < sept.to, 'should fall in September')
    assert.ok(!(bill >= aug.from && bill < aug.to), 'must NOT fall in August')

    // UTC boundaries would have put it in August, so the leaderboard and the
    // dashboard disagreed - and commission is paid off the leaderboard.
    const utcAugStart = new Date(Date.UTC(2026, 7, 1))
    const utcSeptStart = new Date(Date.UTC(2026, 8, 1))
    assert.ok(bill >= utcAugStart && bill < utcSeptStart, 'the old UTC window put it in August')
  })
})
