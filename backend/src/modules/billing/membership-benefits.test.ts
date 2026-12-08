import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { price, type MembershipContext, type PricingInput } from './pricing.js'
import { fromPaise, toPaise } from '../../lib/money.js'

/**
 * THE MEMBERSHIP BENEFIT MATHS.
 *
 * Sits alongside pricing.test.ts as the second half of the non-negotiable
 * billing suite. Every figure below is taken from the client's written
 * specification, including its worked examples - if one of these fails, either
 * the engine drifted or somebody changed the product without saying so.
 *
 * The rule this file exists to defend: a membership NEVER makes a service
 * outright free. It covers the tier's allowance and the customer pays the
 * difference. Get that wrong and the salon gives away its highest-ticket work.
 */

const STAFF = '11111111-1111-1111-1111-111111111111'

const BASIC_CUT = 'svc-basic-cut'
const ADVANCED_CUT = 'svc-advanced-cut'
const HAIR_WASH = 'svc-hair-wash'
const HEAD_MASSAGE = 'svc-head-massage'
const HAIR_SPA = 'svc-hair-spa'

function base(over: Partial<PricingInput> = {}): PricingInput {
  return {
    items: [],
    activeRules: [],
    removedRuleIds: [],
    membership: null,
    commissionRates: { [STAFF]: '5.00' },
    ...over,
  }
}

/** Allowances are the client's: haircut 299, standard 199, premium 349. */
function member(over: Partial<MembershipContext> = {}): MembershipContext {
  return {
    membershipId: 'mem-1',
    planName: 'Gold',
    tier: 'gold',
    /* Zero is the allowance model, which is what every test here exercises
       unless it says otherwise. */
    discountPercent: '0.00',
    haircutsRemaining: 2,
    standardPicksRemaining: 2,
    premiumPicksRemaining: 0,
    haircutAllowance: '299.00',
    standardAllowance: '199.00',
    premiumAllowance: '349.00',
    billDiscountAmount: '0',
    billDiscountMinTotal: '0',
    billDiscountUsed: false,
    redeemedServiceIds: [],
    ...over,
  }
}

const royal = (over: Partial<MembershipContext> = {}) =>
  member({
    planName: 'Royal',
    tier: 'royal',
    standardPicksRemaining: 0,
    premiumPicksRemaining: 2,
    billDiscountAmount: '300.00',
    billDiscountMinTotal: '749.00',
    ...over,
  })

type Flags = { basic?: boolean; std?: boolean; prem?: boolean; benefit?: boolean }

const svc = (id: string, name: string, listPrice: string, f: Flags = {}, quantity = 1) =>
  ({
    kind: 'service',
    serviceId: id,
    name,
    listPrice,
    quantity,
    staffId: STAFF,
    gstRate: '18.00',
    isBasicHaircut: f.basic ?? false,
    inStandardPool: f.std ?? false,
    inPremiumPool: f.prem ?? false,
    useBenefit: f.benefit ?? false,
  }) as const

const plan = (id: string, name: string, planPrice: string) =>
  ({ kind: 'membership', planId: id, name, price: planPrice, quantity: 1 }) as const

/** The invariant that must never break: lines must sum to the invoice total. */
function assertLinesSumToTotal(result: ReturnType<typeof price>) {
  const sum = result.lines.reduce((acc, l) => acc + toPaise(l.lineTotal), 0)
  assert.equal(
    fromPaise(sum),
    result.total,
    `lines sum to ${fromPaise(sum)} but total is ${result.total}`,
  )
}

describe('membership - the free basic haircut', () => {
  it('covers a basic cut in full when it is under the allowance', () => {
    const r = price(base({
      items: [svc(BASIC_CUT, 'Any Hair Cut', '169.00', { basic: true, benefit: true })],
      membership: member(),
    }))

    assert.equal(r.benefitTotal, '169.00')
    assert.equal(r.total, '0.00')
    assert.equal(r.lines[0]!.benefitKind, 'haircut')
    assertLinesSumToTotal(r)
  })

  it('THE PROFIT GUARD: an advanced cut is covered only to the allowance', () => {
    // The client's own example: Rs 999 cut, Rs 299 allowance, customer pays 700.
    const r = price(base({
      items: [svc(ADVANCED_CUT, 'Butterfly Cut', '999.00', { basic: true, benefit: true })],
      membership: member(),
    }))

    assert.equal(r.benefitTotal, '299.00')
    assert.equal(r.total, '700.00')
    assertLinesSumToTotal(r)
  })

  it('does nothing unless the receptionist actually spends the benefit', () => {
    const r = price(base({
      items: [svc(BASIC_CUT, 'Any Hair Cut', '169.00', { basic: true })],
      membership: member(),
    }))

    assert.equal(r.benefitTotal, '0.00')
    assert.equal(r.total, '169.00')
    assert.equal(r.benefitsUsed.length, 0)
  })

  it('stops once the tier has run out of haircuts', () => {
    const r = price(base({
      items: [
        svc(BASIC_CUT, 'Cut', '199.00', { basic: true, benefit: true }),
        svc(BASIC_CUT, 'Cut', '199.00', { basic: true, benefit: true }),
        svc(BASIC_CUT, 'Cut', '199.00', { basic: true, benefit: true }),
      ],
      membership: member({ haircutsRemaining: 2 }),
    }))

    // Two covered, the third paid in full.
    assert.equal(r.benefitTotal, '398.00')
    assert.equal(r.total, '199.00')
    assert.equal(r.benefitsUsed.length, 2)
    assertLinesSumToTotal(r)
  })

  it('a Silver member gets exactly one', () => {
    const r = price(base({
      items: [
        svc(BASIC_CUT, 'Cut', '199.00', { basic: true, benefit: true }),
        svc(BASIC_CUT, 'Cut', '199.00', { basic: true, benefit: true }),
      ],
      membership: member({
        planName: 'Silver', tier: 'silver', haircutsRemaining: 1, standardPicksRemaining: 1,
      }),
    }))

    assert.equal(r.benefitsUsed.filter((b) => b.kind === 'haircut').length, 1)
  })
})

describe('membership - Pick Any benefits', () => {
  it('covers a standard pick up to Rs 199', () => {
    const r = price(base({
      items: [svc(HAIR_WASH, 'Hair Wash', '199.00', { std: true, benefit: true })],
      membership: member(),
    }))

    assert.equal(r.lines[0]!.benefitKind, 'standard')
    assert.equal(r.benefitTotal, '199.00')
    assert.equal(r.total, '0.00')
  })

  it('caps a standard pick at the allowance, customer pays the rest', () => {
    const r = price(base({
      items: [svc(HEAD_MASSAGE, 'Head Massage', '450.00', { std: true, benefit: true })],
      membership: member(),
    }))

    assert.equal(r.benefitTotal, '199.00')
    assert.equal(r.total, '251.00')
  })

  it('the client premium example: Rs 799 service, Rs 349 allowance, pays 450', () => {
    // Bill discount spent already, so this isolates the ALLOWANCE, which is
    // what the client's example is about.
    const r = price(base({
      items: [svc(HAIR_SPA, 'Hair Spa', '799.00', { prem: true, benefit: true })],
      membership: royal({ billDiscountUsed: true }),
    }))

    assert.equal(r.lines[0]!.benefitKind, 'premium')
    assert.equal(r.benefitTotal, '349.00')
    assert.equal(r.total, '450.00')
  })

  it('a pick and the Rs 300 DO combine - both are membership benefits', () => {
    // Only rule discounts are blocked by the Rs 300. A Royal member spending a
    // premium pick on a Rs 799 service still gets their Rs 300, because the
    // bill was over Rs 749 before benefits: 799 - 349 - 300 = 150.
    const r = price(base({
      items: [svc(HAIR_SPA, 'Hair Spa', '799.00', { prem: true, benefit: true })],
      membership: royal(),
    }))

    assert.equal(r.benefitTotal, '349.00')
    assert.equal(r.discountAmount, '300.00')
    assert.equal(r.total, '150.00')
    assertLinesSumToTotal(r)
  })

  it('refuses to spend the same pick on the same service twice', () => {
    const r = price(base({
      items: [
        svc(HAIR_WASH, 'Hair Wash', '199.00', { std: true, benefit: true }),
        svc(HAIR_WASH, 'Hair Wash', '199.00', { std: true, benefit: true }),
      ],
      membership: member({ standardPicksRemaining: 2 }),
    }))

    // Two picks in hand, but the same benefit cannot be taken twice.
    assert.equal(r.benefitsUsed.length, 1)
    assert.equal(r.total, '199.00')
  })

  it('remembers a pick already spent on an earlier visit', () => {
    const r = price(base({
      items: [svc(HAIR_WASH, 'Hair Wash', '199.00', { std: true, benefit: true })],
      membership: member({ redeemedServiceIds: [HAIR_WASH] }),
    }))

    assert.equal(r.benefitsUsed.length, 0)
    assert.equal(r.total, '199.00')
  })

  it('a Royal member cannot spend a standard pick they do not have', () => {
    const r = price(base({
      items: [svc(HAIR_WASH, 'Hair Wash', '199.00', { std: true, benefit: true })],
      membership: royal(),
    }))

    // Standard-only service, Royal holds premium picks. Nothing is covered.
    assert.equal(r.benefitsUsed.length, 0)
    assert.equal(r.total, '199.00')
  })

  it('prefers the haircut credit when a service sits in a pool as well', () => {
    const r = price(base({
      items: [svc(BASIC_CUT, 'Cut', '199.00', { basic: true, std: true, benefit: true })],
      membership: member(),
    }))

    assert.equal(r.lines[0]!.benefitKind, 'haircut')
  })

  it('never applies a benefit to a product', () => {
    const r = price(base({
      items: [
        { kind: 'product', productId: 'p1', name: 'Serum', listPrice: '500.00', quantity: 1, gstRate: '18.00' },
      ],
      membership: member(),
    }))

    assert.equal(r.benefitTotal, '0.00')
    assert.equal(r.total, '500.00')
  })
})

describe('membership - the Royal Rs 300 off a Rs 749+ bill', () => {
  it('THE SPEC EXAMPLE: a Rs 749 bill becomes Rs 449', () => {
    const r = price(base({
      items: [svc(HAIR_SPA, 'Treatment', '749.00', {})],
      membership: royal(),
    }))

    assert.equal(r.billDiscount!.applied, true)
    assert.equal(r.discountAmount, '300.00')
    assert.equal(r.total, '449.00')
    assertLinesSumToTotal(r)
  })

  it('THE SPEC EXAMPLE: a Rs 650 bill reports Rs 99 still to go', () => {
    const r = price(base({
      items: [svc(HAIR_SPA, 'Treatment', '650.00', {})],
      membership: royal(),
    }))

    assert.equal(r.billDiscount!.applied, false)
    assert.equal(r.billDiscount!.shortfall, '99.00')
    assert.equal(r.total, '650.00')
  })

  it('is measured BEFORE benefits, so using the membership cannot lock it out', () => {
    // Ordered 749: a 299 basic cut plus a 450 service. The free haircut takes
    // 299 off, but the threshold reads what was ordered, so 300 still applies.
    const r = price(base({
      items: [
        svc(BASIC_CUT, 'Cut', '299.00', { basic: true, benefit: true }),
        svc(HAIR_SPA, 'Treatment', '450.00', {}),
      ],
      membership: royal(),
    }))

    assert.equal(r.billDiscount!.applied, true)
    assert.equal(r.benefitTotal, '299.00')
    assert.equal(r.discountAmount, '300.00')
    assert.equal(r.total, '150.00')
    assertLinesSumToTotal(r)
  })

  it('is refused once already used', () => {
    const r = price(base({
      items: [svc(HAIR_SPA, 'Treatment', '900.00', {})],
      membership: royal({ billDiscountUsed: true }),
    }))

    assert.equal(r.billDiscount, null)
    assert.equal(r.discountAmount, '0.00')
    assert.equal(r.total, '900.00')
  })

  it('SUPPRESSES rule discounts - the one no-stacking rule', () => {
    const offPeak = {
      id: 'r1', name: 'Off-Peak', type: 'off_peak' as const, percentOff: '15.00',
    }
    const r = price(base({
      items: [svc(HAIR_SPA, 'Treatment', '800.00', {})],
      activeRules: [offPeak],
      membership: royal(),
    }))

    // 15% would have been 120. The Rs 300 wins outright and off-peak is gone.
    assert.equal(r.discountAmount, '300.00')
    assert.equal(r.appliedDiscounts.length, 1)
    assert.equal(r.appliedDiscounts[0]!.type, 'membership')
    assert.equal(r.total, '500.00')
  })

  it('a plain benefit does NOT suppress rule discounts', () => {
    const offPeak = {
      id: 'r1', name: 'Off-Peak', type: 'off_peak' as const, percentOff: '10.00',
    }
    const r = price(base({
      items: [svc(BASIC_CUT, 'Cut', '400.00', { basic: true, benefit: true })],
      activeRules: [offPeak],
      membership: member(),
    }))

    // 299 covered, 10% of the remaining 101 = 10.10.
    assert.equal(r.benefitTotal, '299.00')
    assert.equal(r.discountAmount, '10.10')
    assert.equal(r.total, '90.90')
    assertLinesSumToTotal(r)
  })

  it('can never drive a bill negative', () => {
    const r = price(base({
      items: [svc(BASIC_CUT, 'Cut', '760.00', { basic: true, benefit: true })],
      membership: royal({ haircutsRemaining: 1 }),
    }))

    // Ordered 760 so the threshold is met, but only 461 is left to discount.
    assert.equal(r.benefitTotal, '299.00')
    assert.equal(r.discountAmount, '300.00')
    assert.equal(r.total, '161.00')
    assert.ok(toPaise(r.total) >= 0)
    assertLinesSumToTotal(r)
  })
})

describe('membership - selling a plan on the bill', () => {
  it('adds the fee to the bill and earns nobody commission', () => {
    const r = price(base({
      items: [plan('plan-gold', 'Gold Membership', '549.00')],
    }))

    assert.equal(r.subtotal, '549.00')
    assert.equal(r.total, '549.00')
    assert.equal(r.lines[0]!.type, 'membership')
    assert.equal(r.lines[0]!.commissionAmount, '0.00')
    assert.equal(r.lines[0]!.membershipPlanId, 'plan-gold')
  })

  it('is never touched by a rule discount', () => {
    const offPeak = {
      id: 'r1', name: 'Off-Peak', type: 'off_peak' as const, percentOff: '15.00',
    }
    const r = price(base({
      items: [plan('plan-gold', 'Gold Membership', '549.00')],
      activeRules: [offPeak],
    }))

    assert.equal(r.discountAmount, '0.00')
    assert.equal(r.total, '549.00')
  })

  it('the joining fee does not count towards the Rs 749 threshold', () => {
    // 899 plan + 100 service. Only the 100 is spending at the salon, so the
    // member cannot use the Rs 300 on the very bill that sold it to them.
    const r = price(base({
      items: [
        plan('plan-royal', 'Royal Membership', '899.00'),
        svc(HAIR_WASH, 'Hair Wash', '100.00', {}),
      ],
      membership: royal(),
    }))

    assert.equal(r.billDiscount!.applied, false)
    assert.equal(r.billDiscount!.shortfall, '649.00')
    assert.equal(r.total, '999.00')
    assertLinesSumToTotal(r)
  })
})

describe('membership - the invariant holds across mixed baskets', () => {
  it('benefits, a rule, a product and a plan on one bill still balance', () => {
    const offPeak = {
      id: 'r1', name: 'Off-Peak', type: 'off_peak' as const, percentOff: '15.00',
    }
    const r = price(base({
      items: [
        svc(BASIC_CUT, 'Cut', '399.00', { basic: true, benefit: true }),
        svc(HAIR_WASH, 'Hair Wash', '199.00', { std: true, benefit: true }),
        svc(HAIR_SPA, 'Spa', '1299.00', {}),
        { kind: 'product', productId: 'p1', name: 'Serum', listPrice: '650.00', quantity: 2, gstRate: '18.00' },
        plan('plan-gold', 'Gold Membership', '549.00'),
      ],
      activeRules: [offPeak],
      membership: member(),
    }))

    assertLinesSumToTotal(r)
    // The plan and the product are never discounted or benefit-bearing.
    const planLine = r.lines.find((l) => l.type === 'membership')!
    assert.equal(planLine.discountAmount, '0.00')
    assert.equal(planLine.benefitAmount, '0.00')
    const productLine = r.lines.find((l) => l.type === 'product')!
    assert.equal(productLine.discountAmount, '0.00')
    assert.equal(productLine.benefitAmount, '0.00')
  })

  it('holds over many random baskets', () => {
    for (let seed = 0; seed < 300; seed++) {
      const n = (seed % 4) + 1
      const items = Array.from({ length: n }, (_, i) => {
        const priceRs = `${100 + ((seed * 37 + i * 91) % 1500)}.${String((seed * 7 + i) % 100).padStart(2, '0')}`
        return svc(`s${i}`, `S${i}`, priceRs, {
          basic: (seed + i) % 3 === 0,
          std: (seed + i) % 4 === 0,
          prem: (seed + i) % 5 === 0,
          benefit: (seed + i) % 2 === 0,
        })
      })
      const r = price(base({
        items,
        activeRules: seed % 2
          ? [{ id: 'r1', name: 'R', type: 'off_peak' as const, percentOff: '15.00' }]
          : [],
        membership: seed % 3 ? member() : royal(),
      }))
      assertLinesSumToTotal(r)
      assert.ok(toPaise(r.total) >= 0, `negative total on seed ${seed}`)
    }
  })
})

/**
 * COMMISSION IS TAKEN BEFORE THE ALLOWANCE.
 *
 * The stylist did the same work whether or not the customer was holding a free
 * haircut, and the salon was already paid for that benefit when the plan was
 * sold. Paying commission on the post-benefit line meant a member's free cut
 * earned the barber nothing at all - which is the fastest possible way to have
 * staff quietly stop offering memberships at the counter.
 *
 * A DISCOUNT still pulls commission down with it: that is money the salon
 * chose to give away, and nobody was paid for it.
 */
describe('commission and membership benefits', () => {
  it('pays full commission on a haircut the membership covered entirely', () => {
    const r = price(base({
      items: [svc(BASIC_CUT, 'Any Hair Cut', '169.00', { basic: true, benefit: true })],
      membership: member(),
    }))

    // The customer pays nothing...
    assert.equal(r.lines[0]!.lineTotal, '0.00')
    assert.equal(r.lines[0]!.benefitAmount, '169.00')
    // ...and the stylist is still paid 5% of the 169 cut they performed.
    assert.equal(r.lines[0]!.commissionAmount, '8.45')
  })

  it('pays commission on the whole service when the benefit only part-covers it', () => {
    const r = price(base({
      items: [svc(ADVANCED_CUT, 'Butterfly Cut', '999.00', { basic: true, benefit: true })],
      membership: member(),
    }))

    // 299 allowance, so the customer pays 700.
    assert.equal(r.lines[0]!.benefitAmount, '299.00')
    assert.equal(r.lines[0]!.lineTotal, '700.00')
    // Commission is 5% of the full 999, not of the 700 collected.
    assert.equal(r.lines[0]!.commissionAmount, '49.95')
  })

  it('still follows a DISCOUNT down - that money nobody was paid', () => {
    const r = price(base({
      items: [svc(HAIR_SPA, 'Hair Spa', '1000.00')],
      activeRules: [{ id: 'r1', name: 'Off-Peak', type: 'off_peak', percentOff: '15.00' }],
    }))

    assert.equal(r.lines[0]!.discountAmount, '150.00')
    assert.equal(r.lines[0]!.lineTotal, '850.00')
    // 5% of 850, NOT of 1000.
    assert.equal(r.lines[0]!.commissionAmount, '42.50')
  })

  it('a membership fee still earns nobody commission', () => {
    const r = price(base({
      items: [{
        kind: 'membership', planId: 'plan-gold', name: 'Gold Membership',
        price: '549.00', quantity: 1,
      }],
    }))
    assert.equal(r.lines[0]!.commissionAmount, '0.00')
  })
})

/**
 * THE PERCENTAGE PLAN.
 *
 * An alternative to the allowance model, for salons that sell a plain "so many
 * percent off" card. Zero, which every tier ships with, leaves the allowance
 * behaviour exactly as it was - and every other test in this file is the proof
 * of that.
 *
 * The trade-off is worth stating where somebody configuring it will read it: a
 * blanket percentage is most generous on the most expensive work and has no
 * ceiling, whereas allowances cap the salon's exposure at what was sold. That
 * is why the product prefers allowances and why this is opt-in.
 */

/** A pure percentage card: no allowances, no bill discount. */
const flat = (percent: string, over: Partial<MembershipContext> = {}) =>
  member({
    planName: 'Flat',
    discountPercent: percent,
    haircutsRemaining: 0,
    standardPicksRemaining: 0,
    premiumPicksRemaining: 0,
    billDiscountAmount: '0',
    billDiscountMinTotal: '0',
    ...over,
  })

describe('membership - a percentage plan', () => {
  it('a percentage plan takes its cut off the bill', () => {
    const r = price(base({
      items: [svc(ADVANCED_CUT, 'Advanced Cut', '1000.00')],
      membership: flat('20.00'),
    }))

    assert.equal(r.subtotal, '1000.00')
    assert.equal(r.discountAmount, '200.00', '20 percent of 1000')
    assert.equal(r.total, '800.00')

    const applied = r.appliedDiscounts.find((d) => d.type === 'membership')
    assert.ok(applied, 'the member discount was not recorded on the bill')
    assert.equal(applied.percentOff, '20.00')
    assert.equal(applied.removable, false, 'it is what they bought, not a switch')

    assertLinesSumToTotal(r)
    })

  it('a percentage does NOT stack with an off-peak rule', () => {
    /*
     * The one no-stacking rule in the spec. A member on 20 percent plus a 15
     * percent off-peak window is 35 percent off, which nobody agreed to sell.
     */
    const r = price(base({
      items: [svc(ADVANCED_CUT, 'Advanced Cut', '1000.00')],
      activeRules: [{ id: 'r1', name: 'Off-peak', type: 'off_peak', percentOff: '15.00' }],
      membership: flat('20.00'),
    }))

    assert.equal(r.discountAmount, '200.00', 'the rule discount stacked on top')
    assert.equal(r.appliedDiscounts.length, 1)
    assert.equal(r.appliedDiscounts[0]?.type, 'membership')
    assertLinesSumToTotal(r)
    })

  it('a percentage plan ignores the one-time bill discount', () => {
    // Both are membership benefits. Applying both is two of them on one bill.
    const r = price(base({
      items: [svc(ADVANCED_CUT, 'Advanced Cut', '1000.00')],
      membership: flat('10.00', {
        billDiscountAmount: '300.00',
        billDiscountMinTotal: '0',
        billDiscountUsed: false,
      }),
    }))

    assert.equal(r.discountAmount, '100.00', '10 percent of 1000, not the Rs 300 bill discount')
    assert.equal(r.appliedDiscounts.length, 1)
    assert.equal(r.appliedDiscounts[0]?.percentOff, '10.00')
    assertLinesSumToTotal(r)
    })

  it('allowances come first, and the percentage bites on what is left', () => {
    /*
     * Order matters. Taking the percentage off the gross would discount work the
     * membership had already covered, paying the customer twice for one benefit.
     */
    const r = price(base({
      items: [
        svc(BASIC_CUT, 'Basic Cut', '299.00', { basic: true, benefit: true }),
        svc(ADVANCED_CUT, 'Advanced Cut', '1000.00'),
      ],
      membership: member({ discountPercent: '10.00' }),
    }))

    assert.ok(Number(r.benefitTotal) > 0, 'the haircut allowance was not spent')

    const discountable = Number(r.subtotal) - Number(r.benefitTotal)
    assert.equal(
      r.discountAmount,
      (Math.round(discountable * 10) / 100).toFixed(2),
      'the percentage was taken off the gross rather than the post-allowance amount',
    )
    assertLinesSumToTotal(r)
    })

  it('zero percent leaves the allowance model exactly as it was', () => {
    // The setting every tier ships with, and the regression guard for every
    // other test in this file.
    const r = price(base({
      items: [svc(ADVANCED_CUT, 'Advanced Cut', '1000.00')],
      membership: member({ discountPercent: '0.00' }),
    }))

    assert.ok(
      !r.appliedDiscounts.some((d) => d.name.includes('Member Discount')),
      'a zero percentage produced a discount',
    )
    assert.equal(r.discountAmount, '0.00')
    })
})
