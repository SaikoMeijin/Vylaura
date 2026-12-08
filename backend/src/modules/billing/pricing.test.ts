import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { price, type PricingInput } from './pricing.js'
import { allocate, fromPaise, toPaise } from '../../lib/money.js'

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

const service = (id: string, name: string, listPrice: string, staffId: string | null = STAFF_A, quantity = 1) =>
  ({ kind: 'service', serviceId: id, name, listPrice, quantity, staffId, gstRate: '18.00' }) as const

const product = (id: string, name: string, listPrice: string, quantity = 1) =>
  ({ kind: 'product', productId: id, name, listPrice, quantity, gstRate: '18.00' }) as const

/** The invariant that must never break: lines must sum to the invoice total. */
function assertLinesSumToTotal(result: ReturnType<typeof price>) {
  const sum = result.lines.reduce((acc, l) => acc + toPaise(l.lineTotal), 0)
  assert.equal(
    fromPaise(sum),
    result.total,
    `lines sum to ${fromPaise(sum)} but total is ${result.total}`,
  )
}

describe('money.allocate', () => {
  it('never loses or invents a paisa', () => {
    const parts = allocate(180000, [40000, 70000, 100000])
    assert.equal(parts.reduce((a, b) => a + b, 0), 180000)
    assert.deepEqual(parts, [34286, 60000, 85714])
  })

  it('handles a total that does not divide evenly', () => {
    const parts = allocate(100, [1, 1, 1])
    assert.equal(parts.reduce((a, b) => a + b, 0), 100)
  })

  it('handles zero weights without dividing by zero', () => {
    const parts = allocate(100, [0, 0])
    assert.equal(parts.reduce((a, b) => a + b, 0), 100)
  })
})

describe('pricing - basics', () => {
  it('prices a single service with no discounts', () => {
    const r = price(base({ items: [service('s1', 'Haircut', '400.00')] }))

    assert.equal(r.subtotal, '400.00')
    assert.equal(r.discountAmount, '0.00')
    assert.equal(r.total, '400.00')
    assert.equal(r.lines[0]!.commissionAmount, '20.00') // 5% of 400
    assertLinesSumToTotal(r)
  })

  it('multiplies by quantity', () => {
    const r = price(base({ items: [service('s1', 'Haircut', '400.00', STAFF_A, 3)] }))
    assert.equal(r.total, '1200.00')
    assert.equal(r.lines[0]!.commissionAmount, '60.00')
  })
})

describe('pricing - discounts', () => {
  const offPeak = { id: 'r1', name: 'Afternoon Off-Peak', type: 'off_peak' as const, percentOff: '15.00' }

  it('applies an off-peak rule to services', () => {
    const r = price(base({ items: [service('s1', 'Haircut', '400.00')], activeRules: [offPeak] }))

    assert.equal(r.discountAmount, '60.00')
    assert.equal(r.total, '340.00')
    assert.equal(r.appliedDiscounts[0]!.removable, true)
    assertLinesSumToTotal(r)
  })

  it('NEVER discounts products', () => {
    const r = price(base({
      items: [service('s1', 'Haircut', '400.00'), product('p1', 'Shampoo', '600.00')],
      activeRules: [offPeak],
    }))

    // 15% of the 400 service only, not of the 1000 subtotal.
    assert.equal(r.subtotal, '1000.00')
    assert.equal(r.discountAmount, '60.00')
    assert.equal(r.total, '940.00')

    const productLine = r.lines.find((l) => l.type === 'product')!
    assert.equal(productLine.discountAmount, '0.00')
    assertLinesSumToTotal(r)
  })

  it('stacks two rules additively, not compounded', () => {
    const seasonal = {
      id: 'r2', name: 'Diwali', type: 'seasonal' as const, percentOff: '10.00',
    }
    const r = price(base({
      items: [service('s1', 'Haircut', '1000.00')],
      activeRules: [offPeak, seasonal],
    }))

    // 15 + 10 = 25% of 1000, NOT 23.5% compounded.
    assert.equal(r.discountAmount, '250.00')
    assert.equal(r.total, '750.00')
    assert.equal(r.appliedDiscounts.length, 2)
    assertLinesSumToTotal(r)
  })

  it('honours the receptionist removing a rule', () => {
    const r = price(base({
      items: [service('s1', 'Haircut', '1000.00')],
      activeRules: [offPeak],
      removedRuleIds: ['r1'],
    }))

    assert.equal(r.discountAmount, '0.00')
    assert.equal(r.appliedDiscounts.length, 0)
    assert.equal(r.total, '1000.00')
  })

  it('records what the receptionist removed, and what it was worth', () => {
    const r = price(base({
      items: [service('s1', 'Haircut', '1000.00')],
      activeRules: [offPeak],
      removedRuleIds: ['r1'],
    }))

    assert.equal(r.appliedDiscounts.length, 0)
    assert.equal(r.removedDiscounts.length, 1)
    assert.equal(r.removedDiscounts[0]!.name, 'Afternoon Off-Peak')
    // The owner can see this bill gave up Rs 150 of discount by choice.
    assert.equal(r.removedDiscounts[0]!.amount, '150.00')
    assert.equal(r.total, '1000.00')
  })

  it('caps stacked discounts at 100% so a bill can never go negative', () => {
    const r = price(base({
      items: [service('s1', 'Haircut', '1000.00')],
      activeRules: [
        { id: 'r1', name: 'A', type: 'seasonal', percentOff: '70.00' },
        { id: 'r2', name: 'B', type: 'seasonal', percentOff: '70.00' },
      ],
    }))

    assert.equal(r.total, '0.00')
    assert.ok(toPaise(r.total) >= 0)
  })
})

describe('pricing - combos', () => {
  const combo = {
    kind: 'combo' as const,
    comboId: 'c1',
    name: 'Groom Package',
    comboPrice: '1800.00',
    quantity: 1,
    staffId: STAFF_A,
    services: [
      { serviceId: 's1', name: 'Haircut', listPrice: '400.00', quantity: 1, gstRate: '18.00' },
      { serviceId: 's2', name: 'Beard', listPrice: '700.00', quantity: 1, gstRate: '18.00' },
      { serviceId: 's3', name: 'Facial', listPrice: '1000.00', quantity: 1, gstRate: '18.00' },
    ],
  }

  it('allocates the combo price proportionally and loses nothing', () => {
    const r = price(base({ items: [combo] }))

    assert.equal(r.subtotal, '1800.00')
    assert.equal(r.lines.length, 3)
    assert.deepEqual(
      r.lines.map((l) => l.lineTotal),
      ['342.86', '600.00', '857.14'],
    )
    assertLinesSumToTotal(r)
  })

  it('keeps every line tagged with the combo it came from', () => {
    const r = price(base({ items: [combo] }))
    assert.ok(r.lines.every((l) => l.comboId === 'c1'))
  })

  it('commissions each combo line on its allocated share, post-discount', () => {
    const r = price(base({
      items: [combo],
      activeRules: [{ id: 'r1', name: 'Off-Peak', type: 'off_peak', percentOff: '10.00' }],
    }))

    assert.equal(r.total, '1620.00')
    // 5% of the discounted total, spread across the three lines.
    const commission = r.lines.reduce((a, l) => a + toPaise(l.commissionAmount), 0)
    assert.equal(fromPaise(commission), '81.00') // 5% of 1620
    assertLinesSumToTotal(r)
  })

  it('splits commission between two barbers sharing a bill', () => {
    const r = price(base({
      items: [service('s1', 'Haircut', '400.00', STAFF_A), service('s2', 'Colour', '1600.00', STAFF_B)],
    }))

    const a = r.lines.find((l) => l.staffId === STAFF_A)!
    const b = r.lines.find((l) => l.staffId === STAFF_B)!
    assert.equal(a.commissionAmount, '20.00')
    assert.equal(b.commissionAmount, '80.00')
  })
})

describe('pricing - rounding', () => {
  it('does not leak paise on an awkward percentage', () => {
    const r = price(base({
      items: [service('s1', 'Haircut', '333.33'), service('s2', 'Beard', '166.67', STAFF_B)],
      activeRules: [{ id: 'r1', name: 'Odd', type: 'seasonal', percentOff: '7.00' }],
    }))

    assert.equal(r.subtotal, '500.00')
    assert.equal(r.discountAmount, '35.00')
    assert.equal(r.total, '465.00')
    assertLinesSumToTotal(r)
  })

  it('holds the invariant across many random baskets', () => {
    for (let n = 0; n < 300; n++) {
      const items = Array.from({ length: 1 + (n % 5) }, (_, i) =>
        service(`s${i}`, `Svc ${i}`, `${100 + ((n * 37 + i * 13) % 900)}.${String((n * 7 + i) % 100).padStart(2, '0')}`),
      )
      const r = price(base({
        items,
        activeRules: [{ id: 'r1', name: 'X', type: 'off_peak', percentOff: `${n % 40}.00` }],
      }))
      assertLinesSumToTotal(r)
    }
  })
})
