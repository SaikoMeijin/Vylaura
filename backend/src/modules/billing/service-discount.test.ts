import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { price, type PricingInput } from './pricing.js'
import { fromPaise, toPaise } from '../../lib/money.js'

/**
 * A DISCOUNT SET ON THE SERVICE ITSELF.
 *
 * The client's decision, revised after seeing it work: the offer always comes
 * off, and a rule discount MAY be applied on top - taken on what is left, not
 * on the gross. Whether the rule is given at all stays the owner's call, and
 * the receptionist still applies it deliberately, so nothing stacks by itself.
 *
 * The failure worth guarding against is compounding by accident. A 5% offer
 * plus a 15% off-peak must be 19.25%, not 20% and never 100%; each of those
 * looks like a plausible bill and the salon would only find the difference in
 * a month of margins.
 */

const STAFF_A = '11111111-1111-1111-1111-111111111111'

function base(over: Partial<PricingInput> = {}): PricingInput {
  return {
    items: [],
    activeRules: [],
    removedRuleIds: [],
    membership: null,
    commissionRates: { [STAFF_A]: '5.00' },
    ...over,
  }
}

const service = (
  id: string,
  name: string,
  listPrice: string,
  over: { discountPercent?: string; quantity?: number } = {},
) => ({
  kind: 'service' as const,
  serviceId: id,
  name,
  listPrice,
  quantity: over.quantity ?? 1,
  staffId: STAFF_A,
  gstRate: '18.00',
  discountPercent: over.discountPercent,
})

const OFF_PEAK = {
  id: 'r1', name: 'Off Peak', type: 'off_peak' as const, percentOff: '15.00',
}

function assertLinesSumToTotal(result: ReturnType<typeof price>) {
  const sum = result.lines.reduce((acc, l) => acc + toPaise(l.lineTotal), 0)
  assert.equal(fromPaise(sum), result.total)
}

describe('a discount set on the service', () => {
  it('changes nothing when it is zero, which is almost every service', () => {
    const withZero = price(base({
      items: [service('s1', 'Cut', '500.00', { discountPercent: '0.00' })],
      activeRules: [OFF_PEAK],
    }))
    const without = price(base({
      items: [service('s1', 'Cut', '500.00')],
      activeRules: [OFF_PEAK],
    }))

    assert.equal(withZero.total, without.total)
    assert.equal(withZero.discountAmount, without.discountAmount)
    assert.equal(
      withZero.appliedDiscounts.length, without.appliedDiscounts.length,
      'a zero offer must not add an empty row to the bill',
    )
  })

  it('comes off its own line', () => {
    const result = price(base({
      items: [service('s1', 'Cut', '1000.00', { discountPercent: '20.00' })],
    }))

    assert.equal(result.discountAmount, '200.00')
    assert.equal(result.total, '800.00')
    assert.equal(result.lines[0]!.discountAmount, '200.00')
    assertLinesSumToTotal(result)
  })

  it('lets a rule discount apply ON TOP, taken on what is left', () => {
    const result = price(base({
      items: [service('s1', 'Cut', '1000.00', { discountPercent: '20.00' })],
      activeRules: [OFF_PEAK],
    }))

    // Offer: 20% of 1000 = 200. Off-peak: 15% of the REMAINING 800 = 120.
    // Additive on the gross would be 350; this is 320, and sequential
    // percentages can never reach 100% by accident.
    assert.equal(result.discountAmount, '320.00')
    assert.equal(result.total, '680.00')

    const offPeak = result.appliedDiscounts.find((d) => d.ruleId === OFF_PEAK.id)
    assert.equal(
      offPeak?.amount, '120.00',
      'an Apply button that computes zero is indistinguishable from a broken one',
    )
    assertLinesSumToTotal(result)
  })

  it('gives NOTHING extra until the rule is actually applied', () => {
    // The billing screen starts every bill with all rules switched off, so
    // this is what a discounted service costs by default. Nothing stacks by
    // itself; the receptionist has to ask for it.
    const result = price(base({
      items: [service('s1', 'Cut', '1000.00', { discountPercent: '20.00' })],
      activeRules: [OFF_PEAK],
      removedRuleIds: [OFF_PEAK.id],
    }))

    assert.equal(result.discountAmount, '200.00')
    assert.equal(result.total, '800.00')
  })

  it('reports the real percentage, not 0.00', () => {
    const result = price(base({
      items: [service('s1', 'Advance Hairset', '499.00', { discountPercent: '5.00' })],
    }))

    const offer = result.appliedDiscounts.find((d) => d.type === 'service')
    assert.equal(
      offer?.percentOff, '5.00',
      'an offer labelled 0.00% beside a real deduction contradicts itself',
    )
    assert.equal(offer?.amount, '24.95')
  })

  it('reports no percentage when two offers differ', () => {
    const result = price(base({
      items: [
        service('s1', 'Cut', '1000.00', { discountPercent: '20.00' }),
        service('s2', 'Shave', '400.00', { discountPercent: '10.00' }),
      ],
    }))

    const offer = result.appliedDiscounts.find((d) => d.type === 'service')
    // There is no single percentage, so none is claimed. The screens omit the
    // parenthetical rather than print a wrong one.
    assert.equal(offer?.percentOff, '0.00')
    assert.equal(offer?.amount, '240.00')
  })

  it('spreads the rule across every line, each on its own remainder', () => {
    const result = price(base({
      items: [
        service('s1', 'Cut', '1000.00', { discountPercent: '20.00' }),
        service('s2', 'Shave', '400.00'),
      ],
      activeRules: [OFF_PEAK],
    }))

    // Offer: 20% of 1000 = 200. Off-peak base is 800 + 400 = 1200, so 180.
    assert.equal(result.discountAmount, '380.00')
    assert.equal(result.total, '1020.00')

    const byName = Object.fromEntries(result.lines.map((l) => [l.name, l.discountAmount]))
    // Allocated proportionally to what each line had left: 800 and 400.
    assert.equal(byName['Cut'], '320.00')
    assert.equal(byName['Shave'], '60.00')
    assertLinesSumToTotal(result)
  })

  it('is taken AFTER a membership allowance, not on the gross', () => {
    const result = price(base({
      items: [{
        ...service('s1', 'Basic Cut', '1000.00', { discountPercent: '20.00' }),
        useBenefit: true,
        isBasicHaircut: true,
      }],
      membership: {
        membershipId: 'm1',
        planName: 'Gold',
        tier: 'gold',
        haircutsRemaining: 1,
        standardPicksRemaining: 0,
        premiumPicksRemaining: 0,
        haircutAllowance: '500.00',
        standardAllowance: '0.00',
        premiumAllowance: '0.00',
        billDiscountAmount: '0.00',
        billDiscountMinTotal: '0.00',
        billDiscountUsed: false,
        discountPercent: '0.00',
        redeemedServiceIds: [],
      },
    }))

    // Allowance covers 500. The offer takes 20% of the REMAINING 500 = 100.
    // On the gross it would have been 200 - the salon discounting money the
    // customer had already paid for.
    assert.equal(result.benefitTotal, '500.00')
    assert.equal(result.discountAmount, '100.00')
    assert.equal(result.total, '400.00')
    assertLinesSumToTotal(result)
  })

  it('takes commission down with it, like any other discount', () => {
    const result = price(base({
      items: [service('s1', 'Cut', '1000.00', { discountPercent: '20.00' })],
    }))

    // 5% of 800, not of 1000: a discount is money the salon gave away, so
    // commission follows it down.
    assert.equal(result.lines[0]!.commissionAmount, '40.00')
  })

  it('never applies inside a combo', () => {
    const result = price(base({
      items: [{
        kind: 'combo',
        comboId: 'c1',
        name: 'Groom Package',
        comboPrice: '1000.00',
        quantity: 1,
        staffId: STAFF_A,
        services: [
          { serviceId: 's1', name: 'Cut', listPrice: '700.00', quantity: 1, gstRate: '18.00' },
          { serviceId: 's2', name: 'Shave', listPrice: '500.00', quantity: 1, gstRate: '18.00' },
        ],
      }],
    }))

    // The bundle price IS the discount. Nothing further comes off.
    assert.equal(result.discountAmount, '0.00')
    assert.equal(result.total, '1000.00')
    assertLinesSumToTotal(result)
  })

  it('names the service when only one carries an offer', () => {
    const one = price(base({
      items: [service('s1', 'Hair Spa', '1000.00', { discountPercent: '10.00' })],
    }))
    assert.equal(one.appliedDiscounts[0]!.name, 'Hair Spa offer')
    assert.equal(one.appliedDiscounts[0]!.type, 'service')
    assert.equal(
      one.appliedDiscounts[0]!.removable, false,
      'a price the owner set is not the receptionist\'s to remove',
    )

    const many = price(base({
      items: [
        service('s1', 'Hair Spa', '1000.00', { discountPercent: '10.00' }),
        service('s2', 'Facial', '800.00', { discountPercent: '10.00' }),
      ],
    }))
    assert.equal(
      many.appliedDiscounts.filter((d) => d.type === 'service').length, 1,
      'four discounted services must not print four near-identical rows',
    )
    assert.equal(many.appliedDiscounts[0]!.name, 'Service offers')
    assert.equal(many.appliedDiscounts[0]!.amount, '180.00')
  })

  it('cannot drive a line below zero even at 100% with a rule on top', () => {
    const result = price(base({
      items: [service('s1', 'Free Trim', '300.00', { discountPercent: '100.00' })],
      activeRules: [OFF_PEAK],
    }))

    assert.equal(result.total, '0.00')
    assert.equal(result.discountAmount, '300.00')
    assert.equal(result.lines[0]!.lineTotal, '0.00')
  })

  it('respects quantity', () => {
    const result = price(base({
      items: [service('s1', 'Cut', '500.00', { discountPercent: '10.00', quantity: 3 })],
    }))

    // 10% of 1500, not of 500.
    assert.equal(result.discountAmount, '150.00')
    assert.equal(result.total, '1350.00')
  })
})
