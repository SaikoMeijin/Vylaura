import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  currentMonth, localDateParts, monthRange, startOfDay, startOfMonth, startOfNextMonth,
} from '../../lib/period.js'
import { buildGoal, goalStatus } from './dashboard.service.js'

/**
 * These tests exist because the whole dashboard is built on "today" and "this
 * month", and both of those mean something different in Mumbai than they do on
 * a UTC server.
 */
describe('period boundaries in salon-local time', () => {
  it('reads the local calendar date, not the UTC one', () => {
    // 2026-08-29T20:00Z is already 01:30 on the 30th in IST.
    assert.deepEqual(
      localDateParts(new Date('2026-08-29T20:00:00Z')),
      { year: 2026, month: 8, day: 30 },
    )
  })

  it('starts the day at midnight IST, which is 18:30 UTC the day before', () => {
    const start = startOfDay(new Date('2026-08-30T09:00:00Z'))
    assert.equal(start.toISOString(), '2026-08-29T18:30:00.000Z')
  })

  it('THE BUG THIS PREVENTS: 3 AM IST still counts as the previous day nowhere', () => {
    // A bill rung up at 00:30 IST on the 30th and one at 23:00 IST on the 30th
    // must land in the same "today". On UTC boundaries they would not.
    const early = new Date('2026-08-29T19:00:00Z') // 00:30 IST, 30 Aug
    const late = new Date('2026-08-30T17:30:00Z')  // 23:00 IST, 30 Aug
    assert.equal(startOfDay(early).toISOString(), startOfDay(late).toISOString())
  })

  it('starts the month at midnight IST on the 1st', () => {
    const start = startOfMonth(new Date('2026-08-15T12:00:00Z'))
    assert.equal(start.toISOString(), '2026-07-31T18:30:00.000Z')
  })

  it('rolls the month over correctly on the 1st', () => {
    // 2026-08-31T19:00Z is 00:30 IST on 1 September - a new month locally.
    const at = new Date('2026-08-31T19:00:00Z')
    assert.equal(localDateParts(at).month, 9)
    assert.equal(startOfMonth(at).toISOString(), '2026-08-31T18:30:00.000Z')
  })

  it('handles the December to January boundary', () => {
    const at = new Date('2026-12-15T12:00:00Z')
    assert.equal(startOfNextMonth(at).toISOString(), '2026-12-31T18:30:00.000Z')

    const { from, to } = monthRange(2026, 12)
    assert.equal(from.toISOString(), '2026-11-30T18:30:00.000Z')
    assert.equal(to.toISOString(), '2026-12-31T18:30:00.000Z')
  })

  it('month ranges are half-open and adjacent, so nothing is double counted', () => {
    const aug = monthRange(2026, 8)
    const sep = monthRange(2026, 9)
    assert.equal(aug.to.toISOString(), sep.from.toISOString())
  })

  it('currentMonth agrees with localDateParts', () => {
    const at = new Date('2026-08-31T19:00:00Z')
    assert.deepEqual(currentMonth(at), { year: 2026, month: 9 })
  })
})

describe('revenue goal banding', () => {
  it('matches the colours in the spec', () => {
    assert.equal(goalStatus(0), 'red')
    assert.equal(goalStatus(29.9), 'red')
    assert.equal(goalStatus(30), 'amber')
    assert.equal(goalStatus(69.9), 'amber')
    assert.equal(goalStatus(70), 'green')
    assert.equal(goalStatus(99.9), 'green')
    assert.equal(goalStatus(100), 'gold')
    assert.equal(goalStatus(140), 'gold')
  })

  it('builds the tracker the owner dashboard renders', () => {
    const goal = buildGoal('345000.00', 600_000)
    assert.deepEqual(goal, {
      target: '600000.00',
      current: '345000.00',
      percent: 57.5,
      status: 'amber',
    })
  })

  it('handles a branch that has taken nothing yet', () => {
    const goal = buildGoal('0.00', 600_000)
    assert.equal(goal.percent, 0)
    assert.equal(goal.status, 'red')
  })

  it('does not break when a branch beats its target', () => {
    const goal = buildGoal('750000.00', 600_000)
    assert.equal(goal.percent, 125)
    assert.equal(goal.status, 'gold')
  })

  it('never divides by zero on an unconfigured goal', () => {
    const goal = buildGoal('1000.00', 0)
    assert.equal(goal.percent, 0)
  })
})
