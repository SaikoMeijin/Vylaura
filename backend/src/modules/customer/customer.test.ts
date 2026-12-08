import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { isValidPhone, normalizePhone, toWhatsAppNumber } from '../../lib/phone.js'
import { AppError } from '../../lib/errors.js'
import { segment } from './segmentation.js'

describe('phone normalisation', () => {
  it('accepts a plain 10-digit number', () => {
    assert.equal(normalizePhone('9876543210'), '9876543210')
  })

  it('collapses every way a receptionist might type the same number', () => {
    const variants = [
      '9876543210',
      '98765 43210',
      '98765-43210',
      '+91 98765 43210',
      '+919876543210',
      '919876543210',
      '09876543210',
      '0 98765 43210',
      ' 9876543210 ',
      '(+91) 9876-543210',
    ]
    // If any of these produced a different result, the same person would end
    // up as several customer records and the billing lookup would miss.
    for (const v of variants) {
      assert.equal(normalizePhone(v), '9876543210', `failed on: ${v}`)
    }
  })

  it('does NOT truncate a real number that happens to start with 91', () => {
    // "9198765432" is a valid 10-digit mobile, not a country code + 8 digits.
    assert.equal(normalizePhone('9198765432'), '9198765432')
  })

  it('rejects numbers that are not Indian mobiles', () => {
    for (const bad of ['1234567890', '5876543210', '98765', '98765432101234', 'abcdefghij', '']) {
      assert.throws(
        () => normalizePhone(bad),
        (err: unknown) => err instanceof AppError && err.code === 'VALIDATION_FAILED',
        `should have rejected: ${bad}`,
      )
    }
  })

  it('isValidPhone never throws', () => {
    assert.equal(isValidPhone('+91 98765 43210'), true)
    assert.equal(isValidPhone('nonsense'), false)
  })

  it('prepends 91 only when calling WhatsApp', () => {
    assert.equal(toWhatsAppNumber('9876543210'), '919876543210')
  })
})

describe('customer segmentation', () => {
  const NOW = new Date('2026-08-29T12:00:00Z')
  const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000)

  it('a first-time visitor is New and Active', () => {
    const s = segment({ totalVisits: 1, recentVisits: 1, lastVisitAt: daysAgo(1), hasActiveMembership: false }, NOW)
    assert.deepEqual(s, { category: 'new', isActive: true })
  })

  it('someone who just registered but never visited is New and Active', () => {
    const s = segment({ totalVisits: 0, recentVisits: 0, lastVisitAt: null, hasActiveMembership: false }, NOW)
    assert.deepEqual(s, { category: 'new', isActive: true })
  })

  it('2+ visits in the last 3 months is Regular', () => {
    const s = segment({ totalVisits: 3, recentVisits: 2, lastVisitAt: daysAgo(10), hasActiveMembership: false }, NOW)
    assert.equal(s.category, 'regular')
  })

  it('VIP IS GONE: lifetime visits no longer promote anyone', () => {
    // Value is expressed by the membership tier a customer holds, not by a
    // count nobody at the counter can act on. Somebody with 24 lifetime visits
    // but none recently is simply not a Regular any more.
    const s = segment({ totalVisits: 24, recentVisits: 1, lastVisitAt: daysAgo(5), hasActiveMembership: false }, NOW)
    assert.equal(s.category, 'new')
  })

  it('VIP IS GONE: holding a membership no longer changes the category', () => {
    const s = segment({ totalVisits: 0, recentVisits: 0, lastVisitAt: null, hasActiveMembership: true }, NOW)
    assert.equal(s.category, 'new')
  })

  it('goes Inactive after 3 months without a visit', () => {
    const s = segment({ totalVisits: 4, recentVisits: 0, lastVisitAt: daysAgo(100), hasActiveMembership: false }, NOW)
    assert.equal(s.isActive, false)
  })

  it('a long-standing customer who lapsed is Inactive, whatever they once spent', () => {
    const s = segment({ totalVisits: 24, recentVisits: 0, lastVisitAt: daysAgo(180), hasActiveMembership: false }, NOW)
    assert.deepEqual(s, { category: 'new', isActive: false })
  })

  it('a returning lapsed customer becomes Active again on their next visit', () => {
    const s = segment({ totalVisits: 25, recentVisits: 1, lastVisitAt: daysAgo(0), hasActiveMembership: false }, NOW)
    assert.deepEqual(s, { category: 'new', isActive: true })
  })

  it('and Regular again once they have been in twice inside the window', () => {
    const s = segment({ totalVisits: 26, recentVisits: 2, lastVisitAt: daysAgo(0), hasActiveMembership: false }, NOW)
    assert.deepEqual(s, { category: 'regular', isActive: true })
  })
})
