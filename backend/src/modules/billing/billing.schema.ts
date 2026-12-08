import { z } from 'zod'

const uuid = z.string().uuid()

/**
 * A tip on one line. Optional, and absent means none - which is most lines.
 *
 * Bounded on purpose. A tip is NOT part of the bill total, so nothing
 * downstream would ever have refused a five-figure one; the only realistic way
 * to produce it is a receptionist typing the bill amount into the tip box.
 */
const tipAmount = z.string()
  .regex(/^\d+(\.\d{1,2})?$/, 'Expected an amount like "50.00".')
  .refine((v) => Number(v) <= 20000, 'That tip looks like a mistake. Check the amount.')
  .optional()

export const basketItemSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('service'),
    serviceId: uuid,
    quantity: z.number().int().min(1).max(50),
    /**
     * REQUIRED. Optional here used to mean commission silently came out 0.00
     * and the line vanished from the leaderboard's inner join - a normal
     * looking bill where the barber who did the work was paid nothing, with
     * nothing in the response to notice.
     */
    staffId: uuid,
    /**
     * Required only for services flagged isPriceVariable - straightening,
     * perming, anything priced by hair length. The server rejects it on a
     * fixed-price service, so a client cannot set its own prices.
     */
    unitPrice: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
    /**
     * Spend one membership benefit on this line.
     *
     * The SERVER decides which benefit that is and what it covers - the client
     * only asks. A client that could name the benefit could name the allowance
     * too, and a membership would stop protecting anything.
     */
    useBenefit: z.boolean().optional(),
    /**
     * A tip for the staff member on this line.
     *
     * Excluded from the subtotal, from every discount, from the total the
     * customer is charged, and from the commission base. It is recorded so the
     * tip reaches the person who earned it on the Staff page, and so a
     * customer's generosity is visible on their record.
     */
    tipAmount,
  }),
  z.object({
    type: z.literal('combo'),
    comboId: uuid,
    quantity: z.number().int().min(1).max(50),
    /** REQUIRED, same reason as above. */
    staffId: uuid,
    /** Allocated across the combo's member lines, like the combo price. */
    tipAmount,
  }),
  z.object({
    type: z.literal('product'),
    productId: uuid,
    quantity: z.number().int().min(1).max(500),
  }),
  z.object({
    /**
     * A membership plan sold at the counter, on the bill like anything else.
     * One per bill - a customer cannot hold two memberships at once, so a
     * quantity would only ever be a mistake.
     */
    type: z.literal('membership'),
    planId: uuid,
    quantity: z.literal(1).default(1),
  }),
])

/**
 * A bill the salon missed, entered after the fact with the date and time it
 * actually happened.
 *
 * Salon-local wall clock, deliberately NOT an instant. See localDateTime() in
 * lib/period.ts for why an ISO string from the browser is the wrong thing to
 * accept here.
 */
export const backdateSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time like 14:30'),
})

export const quoteSchema = z.object({
  customerId: uuid.nullable().optional(),
  /**
   * ON THE QUOTE TOO, not only on the invoice.
   *
   * Discount rules are time-bound, so a bill dated last Tuesday afternoon has
   * to be priced against the rules that were live last Tuesday afternoon. If
   * only the invoice knew the date, the quote on screen would be today's price
   * and the save would come back 422 "the price changed" - on a bill nobody
   * had touched.
   */
  backdate: backdateSchema.optional(),
  /**
   * Bounded on purpose. A real bill is a handful of lines; the cap is what
   * stops a single request from turning into thousands of catalogue lookups
   * and a proportional amount of pricing work. Unbounded, one client could
   * hold the connection pool open and stop the salon billing anyone.
   */
  items: z.array(basketItemSchema)
    .min(1, 'Add at least one service or product.')
    .max(100, 'That is too many lines for one bill.'),
  removedDiscountRuleIds: z.array(uuid).max(50).default([]),
  branchId: uuid.optional(), // Super Owner only
})

const money = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Expected an amount like "500" or "500.00".')

/**
 * How a bill was tendered when it was not paid one way.
 *
 * Amounts, not percentages, because that is what the receptionist has in front
 * of them: the customer hands over Rs 500 in notes and pays the rest by UPI.
 * Every method is optional and defaults to zero, and the SERVER checks the
 * three sum to the bill total - a split that does not add up is a till that
 * will not reconcile, and it is worth refusing at the counter where somebody
 * can still ask the customer.
 */
export const paymentSplitSchema = z.object({
  cash: money.default('0.00'),
  upi: money.default('0.00'),
  card: money.default('0.00'),
})

export const createInvoiceSchema = quoteSchema
  .extend({
    /**
     * OPTIONAL ONLY WHEN `paymentSplit` IS GIVEN, and the refinement below is
     * what makes that true. On a split bill the server derives it from the
     * largest component rather than trusting the client, so that every
     * existing filter and report keeps working on a single column.
     */
    paymentMethod: z.enum(['cash', 'upi', 'card']).optional(),
    paymentSplit: paymentSplitSchema.optional(),
    /**
     * What the receptionist saw on screen. If the server recomputes something
     * different - a price changed mid-basket, an off-peak window closed while
     * the bill was open - we refuse rather than silently charging a different
     * amount than the one quoted to the customer standing at the counter.
     */
    expectedTotal: z.string().regex(/^\d+(\.\d{2})?$/, 'Expected a money string like "1836.00".'),
  })
  .refine((v) => v.paymentMethod !== undefined || v.paymentSplit !== undefined, {
    message: 'Choose how this bill was paid.',
    path: ['paymentMethod'],
  })

export const voidInvoiceSchema = z.object({
  reason: z.string().min(3, 'Give a reason.').max(500),
})

export const listInvoicesSchema = z.object({
  /** Matches invoice number, customer name, or customer phone. */
  search: z.string().trim().max(120).optional(),
  /** Bills containing a line performed by this staff member. */
  staffId: uuid.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  /**
   * Local calendar dates from the date picker, NOT instants.
   *
   * z.coerce.date() read them as UTC midnight, which in IST lands at 05:30 on
   * the chosen day - so "to: 1 September" cut off partway through the 31st and
   * the whole of the 1st went missing. They are resolved against salon time in
   * the service instead.
   */
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional(),
  paymentMethod: z.enum(['cash', 'upi', 'card']).optional(),
  status: z.enum(['completed', 'voided']).optional(),
  branchId: uuid.optional(),
})

export type BasketItem = z.infer<typeof basketItemSchema>
export type QuoteInput = z.infer<typeof quoteSchema>
export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>
export type ListInvoicesQuery = z.infer<typeof listInvoicesSchema>
