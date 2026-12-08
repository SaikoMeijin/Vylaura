import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { basketItemSchema, listInvoicesSchema, createInvoiceSchema } from './billing.schema.js'

const UUID = '11111111-1111-1111-1111-111111111111'

/**
 * Regression tests for the frontend punchlist.
 *
 * These sit at the SCHEMA level on purpose. The service layer takes
 * already-parsed input, so calling it directly proves nothing about what a real
 * HTTP request is allowed to send - validate() at the route is the boundary
 * that matters, and this is the same schema it runs.
 */
describe('punchlist B3 - a service line must name who performed it', () => {
  it('rejects a service item with no staffId', () => {
    // Optional here used to mean commission silently came out 0.00 and the line
    // vanished from the leaderboard's inner join: a normal-looking bill where
    // the barber who did the work was paid nothing, and nothing in the response
    // to notice.
    const result = basketItemSchema.safeParse({
      type: 'service', serviceId: UUID, quantity: 1,
    })
    assert.equal(result.success, false)
  })

  it('rejects an explicit null staffId', () => {
    const result = basketItemSchema.safeParse({
      type: 'service', serviceId: UUID, quantity: 1, staffId: null,
    })
    assert.equal(result.success, false)
  })

  it('rejects a combo with no staffId', () => {
    const result = basketItemSchema.safeParse({
      type: 'combo', comboId: UUID, quantity: 1,
    })
    assert.equal(result.success, false)
  })

  it('accepts a service line that names its staff', () => {
    const result = basketItemSchema.safeParse({
      type: 'service', serviceId: UUID, quantity: 1, staffId: UUID,
    })
    assert.equal(result.success, true)
  })

  it('still allows a product line with no staff - nobody performs a shampoo', () => {
    const result = basketItemSchema.safeParse({
      type: 'product', productId: UUID, quantity: 2,
    })
    assert.equal(result.success, true)
  })
})

describe('punchlist G7 - card is an accepted payment method', () => {
  it('accepts cash, upi and card on a new invoice', () => {
    for (const paymentMethod of ['cash', 'upi', 'card'] as const) {
      const result = createInvoiceSchema.safeParse({
        items: [{ type: 'service', serviceId: UUID, quantity: 1, staffId: UUID }],
        paymentMethod,
        expectedTotal: '400.00',
      })
      assert.equal(result.success, true, `${paymentMethod} should be accepted`)
    }
  })

  it('still rejects a payment method that does not exist', () => {
    const result = createInvoiceSchema.safeParse({
      items: [{ type: 'service', serviceId: UUID, quantity: 1, staffId: UUID }],
      paymentMethod: 'razorpay',
      expectedTotal: '400.00',
    })
    assert.equal(result.success, false)
  })

  it('filters the invoice list by card', () => {
    const result = listInvoicesSchema.safeParse({ paymentMethod: 'card' })
    assert.equal(result.success, true)
  })
})

describe('punchlist G1 - the invoice list can actually be searched', () => {
  it('keeps search and staffId instead of silently stripping them', () => {
    // validate() calls .parse(), which drops unknown keys rather than
    // rejecting them - so an unsupported filter used to return a full,
    // unfiltered page that looked like it had simply found everything.
    const result = listInvoicesSchema.safeParse({
      search: 'MUM01-000123', staffId: UUID,
    })
    assert.equal(result.success, true)
    assert.equal(result.data?.search, 'MUM01-000123')
    assert.equal(result.data?.staffId, UUID)
  })
})
