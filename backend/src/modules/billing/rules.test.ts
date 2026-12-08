import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { isRuleActiveAt, localParts, type StoredRule } from './rules.js'

const offPeak: StoredRule = {
  id: 'r1',
  name: 'Afternoon Off-Peak',
  type: 'off_peak',
  percentOff: '15.00',
  daysOfWeek: [1, 2, 3, 4, 5], // Mon-Fri
  startTime: '13:00',
  endTime: '16:00',
  startsOn: null,
  endsOn: null,
  isActive: true,
}

/** 2026-08-31 is a Monday. IST is UTC+5:30. */
const istMonday = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  const utcMinutes = h! * 60 + m! - 330
  return new Date(Date.UTC(2026, 7, 31, 0, utcMinutes))
}

describe('localParts - timezone handling', () => {
  it('reads the salon clock, not the server clock', () => {
    // 09:00 UTC is 14:30 IST - inside the afternoon window.
    const p = localParts(new Date('2026-08-31T09:00:00Z'))
    assert.equal(p.minutes, 14 * 60 + 30)
    assert.equal(p.weekday, 1) // Monday
    assert.equal(p.date, '2026-08-31')
  })

  it('rolls the date over correctly late at night IST', () => {
    // 2026-08-31T20:00Z is 2026-09-01T01:30 IST - next day, Tuesday.
    const p = localParts(new Date('2026-08-31T20:00:00Z'))
    assert.equal(p.date, '2026-09-01')
    assert.equal(p.weekday, 2)
  })
})

describe('isRuleActiveAt', () => {
  it('applies inside the window', () => {
    assert.equal(isRuleActiveAt(offPeak, istMonday('14:00')), true)
  })

  it('does not apply before the window', () => {
    assert.equal(isRuleActiveAt(offPeak, istMonday('12:59')), false)
  })

  it('treats the end of the window as exclusive', () => {
    assert.equal(isRuleActiveAt(offPeak, istMonday('15:59')), true)
    assert.equal(isRuleActiveAt(offPeak, istMonday('16:00')), false)
  })

  it('is the bug this file exists to prevent: 09:00 UTC IS off-peak in India', () => {
    // Naive UTC handling would say 09:00 is outside 13:00-16:00 and skip the
    // discount, when locally it is 14:30 and the discount should apply.
    assert.equal(isRuleActiveAt(offPeak, new Date('2026-08-31T09:00:00Z')), true)
  })

  it('respects weekday restrictions', () => {
    // 2026-08-30 is a Sunday - not in Mon-Fri.
    const sunday = new Date('2026-08-30T09:00:00Z')
    assert.equal(isRuleActiveAt(offPeak, sunday), false)
  })

  it('ignores an inactive rule', () => {
    assert.equal(isRuleActiveAt({ ...offPeak, isActive: false }, istMonday('14:00')), false)
  })

  it('honours seasonal date windows', () => {
    const seasonal: StoredRule = {
      ...offPeak,
      type: 'seasonal',
      daysOfWeek: null,
      startTime: null,
      endTime: null,
      startsOn: '2026-09-01',
      endsOn: '2026-09-30',
    }
    assert.equal(isRuleActiveAt(seasonal, new Date('2026-08-31T09:00:00Z')), false)
    assert.equal(isRuleActiveAt(seasonal, new Date('2026-09-15T09:00:00Z')), true)
    assert.equal(isRuleActiveAt(seasonal, new Date('2026-10-01T09:00:00Z')), false)
  })

  it('handles a window that wraps past midnight', () => {
    const lateNight: StoredRule = {
      ...offPeak,
      daysOfWeek: null,
      startTime: '22:00',
      endTime: '02:00',
    }
    assert.equal(isRuleActiveAt(lateNight, istMonday('23:00')), true)
    assert.equal(isRuleActiveAt(lateNight, istMonday('01:00')), true)
    assert.equal(isRuleActiveAt(lateNight, istMonday('12:00')), false)
  })
})
