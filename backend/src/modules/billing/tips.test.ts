import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { price, type PricingInput } from './pricing.js'
import { fromPaise, toPaise } from '../../lib/money.js'

/**
 * A TIP IS NOT PART OF THE BILL.
 *
 * Everything here is one assertion in different clothes: a tip must never
 * reach the subtotal, a discount base, a membership allowance, the invoice
 * total, or - the expensive one - the commission base. Getting that wrong
 * costs the salon a percentage of money it never received, on every tipped
 * bill, and the arithmetic looks entirely plausible while it does it.
 */

const STAFF_A = '11111111-1111-1111-1111-111111111111'
const STAFF_B = '22222222-2222-2222-2222-222222222222'

function base(over: Partial<PricingInput> = {}): PricingInput {
  return {
    items: [],
    activeRules: [],
    removedRuleIds: [],
    membership: null,
    commissionRates: { [STAFF_A]: '5.00', [STAFF_B]: '5.00' },
    ...over,
  }
}

const service = (
  id: string,
  name: string,
  listPrice: string,
  over: { staffId?: string | null; quantity?: number; tipAmount?: string } = {},
) => ({
  kind: 'service' as const,
  serviceId: id,
  name,
  listPrice,
  quantity: over.quantity ?? 1,
  staffId: over.staffId === undefined ? STAFF_A : over.staffId,
  gstRate: '18.00',
  tipAmount: over.tipAmount,
})

/** The invariant that must never break: lines sum to the invoice total. */
function assertLinesSumToTotal(result: ReturnType<typeof price>) {
  const sum = result.lines.reduce((acc, l) => acc + toPaise(l.lineTotal), 0)
  assert.equal(fromPaise(sum), result.total)
}

describe('tips are outside the bill', () => {
  it('defaults to zero when nothing is entered', () => {
    const result = price(base({ items: [service('s1', 'Cut', '500.00')] }))

    assert.equal(result.tipTotal, '0.00')
    assert.equal(result.lines[0]!.tipAmount, '0.00')
    // A bill with no tip must be byte-for-byte the bill it was before tips
    // existed, or every existing screen quietly changes.
    assert.equal(result.amountCollected, result.total)
  })

  it('never touches the subtotal or the total', () => {
    const withTip = price(
      base({ items: [service('s1', 'Cut', '500.00', { tipAmount: '100.00' })] }),
    )
    const without = price(base({ items: [service('s1', 'Cut', '500.00')] }))

    assert.equal(withTip.subtotal, without.subtotal)
    assert.equal(withTip.total, without.total)
    assert.equal(withTip.total, '500.00')

    // It surfaces only in its own fields.
    assert.equal(withTip.tipTotal, '100.00')
    assert.equal(withTip.amountCollected, '600.00')
    assertLinesSumToTotal(withTip)
  })

  it('is NOT in the commission base - the salon does not pay 5% of a tip', () => {
    const result = price(
      base({ items: [service('s1', 'Cut', '500.00', { tipAmount: '1000.00' })] }),
    )

    // 5% of 500, not of 1500. A tip ten times the service price must move
    // this figure by nothing at all.
    assert.equal(result.lines[0]!.commissionAmount, '25.00')
  })

  it('is not discounted, however large the discount', () => {
    const result = price(
      base({
        items: [service('s1', 'Cut', '1000.00', { tipAmount: '200.00' })],
        activeRules: [
          { id: 'r1', name: 'Off Peak', type: 'off_peak', percentOff: '50.00' },
        ],
      }),
    )

    // The discount bites the service only: 50% of 1000.
    assert.equal(result.discountAmount, '500.00')
    assert.equal(result.total, '500.00')
    // The tip is untouched, and the customer still hands over the tip in full.
    assert.equal(result.tipTotal, '200.00')
    assert.equal(result.amountCollected, '700.00')
    // Commission follows the discount down, and still ignores the tip.
    assert.equal(result.lines[0]!.commissionAmount, '25.00')
    assertLinesSumToTotal(result)
  })

  it('is not covered by a membership allowance', () => {
    const result = price(
      base({
        items: [
          {
            ...service('s1', 'Basic Cut', '400.00', { tipAmount: '50.00' }),
            useBenefit: true,
            isBasicHaircut: true,
          },
        ],
        membership: {
          membershipId: 'm1',
          planName: 'Gold',
          tier: 'gold',
          haircutsRemaining: 1,
          standardPicksRemaining: 0,
          premiumPicksRemaining: 0,
          haircutAllowance: '400.00',
          standardAllowance: '0.00',
          premiumAllowance: '0.00',
          billDiscountAmount: '0.00',
          billDiscountMinTotal: '0.00',
          billDiscountUsed: false,
          discountPercent: '0.00',
          redeemedServiceIds: [],
        },
      }),
    )

    // The haircut is fully covered, so the bill itself is nil.
    assert.equal(result.total, '0.00')
    assert.equal(result.benefitTotal, '400.00')
    // The tip is still owed - an allowance covers the service, not a gratuity.
    assert.equal(result.tipTotal, '50.00')
    assert.equal(result.amountCollected, '50.00')
  })

  it('splits a combo tip across its lines without losing a paisa', () => {
    const result = price(
      base({
        items: [
          {
            kind: 'combo',
            comboId: 'c1',
            name: 'Groom Package',
            comboPrice: '1800.00',
            quantity: 1,
            staffId: STAFF_A,
            // 100 across weights 400/700/1000 does not divide evenly, which is
            // the whole point of allocating rather than rounding each share.
            tipAmount: '100.00',
            services: [
              { serviceId: 's1', name: 'Cut', listPrice: '400.00', quantity: 1, gstRate: '18.00' },
              { serviceId: 's2', name: 'Beard', listPrice: '700.00', quantity: 1, gstRate: '18.00' },
              { serviceId: 's3', name: 'Facial', listPrice: '1000.00', quantity: 1, gstRate: '18.00' },
            ],
          },
        ],
      }),
    )

    const tipPaise = result.lines.reduce((sum, l) => sum + toPaise(l.tipAmount), 0)
    assert.equal(fromPaise(tipPaise), '100.00')
    assert.equal(result.tipTotal, '100.00')
    // The combo price is unaffected by the tip riding along with it.
    assert.equal(result.total, '1800.00')
    assertLinesSumToTotal(result)
  })

  it('keeps each stylist tip on their own line', () => {
    const result = price(
      base({
        items: [
          service('s1', 'Cut', '500.00', { staffId: STAFF_A, tipAmount: '100.00' }),
          service('s2', 'Shave', '300.00', { staffId: STAFF_B, tipAmount: '50.00' }),
        ],
      }),
    )

    const byStaff = Object.fromEntries(
      result.lines.map((l) => [l.staffId, l.tipAmount]),
    )
    assert.equal(byStaff[STAFF_A], '100.00')
    assert.equal(byStaff[STAFF_B], '50.00')
    assert.equal(result.tipTotal, '150.00')
    assert.equal(result.total, '800.00')
  })

  it('a tip on a line is per line, not multiplied by quantity', () => {
    const result = price(
      base({
        items: [service('s1', 'Cut', '500.00', { quantity: 3, tipAmount: '100.00' })],
      }),
    )

    // The box sits beside the line and the receptionist types what was handed
    // over. Multiplying it by the quantity would triple a tip nobody gave.
    assert.equal(result.tipTotal, '100.00')
    assert.equal(result.total, '1500.00')
  })
})
