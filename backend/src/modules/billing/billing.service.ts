import type { Ctx } from '../../lib/context.js'
import { resolveBranchScope } from '../../lib/context.js'
import { AppError, businessRule, forbidden, isUniqueViolation } from '../../lib/errors.js'
import { fromPaise, toPaise } from '../../lib/money.js'
import {
  addDaysLocal, currentMonth, localDateParts, localDateTime, localDayStart, todayLocal,
} from '../../lib/period.js'
import {
  price, type MembershipContext, type PricingItem, type PricingResult,
} from './pricing.js'

/**
 * Stands in for a membership that does not exist yet, because it is being sold
 * on the bill currently being priced. Never reaches the database - the repo
 * replaces it with the real id inside the invoice transaction.
 */
const PENDING_MEMBERSHIP = 'pending-membership'
import { activeRulesAt } from './rules.js'
import * as repo from './billing.repo.js'
import type { BasketItem, CreateInvoiceInput, QuoteInput } from './billing.schema.js'
import type { DiscountRecord, PaymentSplit } from '../../db/schema/billing.js'
import { resegment } from '../customer/customer.service.js'
import { QUEUE, enqueue } from '../../jobs/index.js'
import { isConfigured as whatsappConfigured } from '../whatsapp/whatsapp.client.js'
import { logger } from '../../lib/logger.js'
import { safeFetch } from '../../lib/safe-fetch.js'
import { assertPdfTotalsAgree, renderInvoicePdf, type InvoicePdfData } from './invoice-pdf.js'

/**
 * Discount control is a real permission, not a UI hint.
 *
 * The access matrix gives Super Owner, Owner, and Receptionist the authority to
 * remove an auto-applied discount - the receptionist is the final word at the
 * counter. Staff do not have it. The permission strings sent to the frontend
 * are only there to hide buttons; this is where it is actually enforced.
 */
export function assertMayRemoveDiscounts(ctx: Ctx, removedRuleIds: string[]) {
  if (removedRuleIds.length > 0 && ctx.role === 'staff') {
    throw forbidden('Only a receptionist or owner can remove a discount.')
  }
}

/**
 * ONE RULE DISCOUNT PER BILL.
 *
 * A salon may have several offers live at the same instant - an afternoon
 * off-peak window running through a Diwali season, say. The pricing engine is
 * capable of stacking them additively, but the client's rule is that a customer
 * gets ONE: the receptionist picks which, and the rest stay on the bill as
 * "available, not applied".
 *
 * Refusing rather than silently keeping the best one is deliberate. Quietly
 * dropping a rule would make the quote disagree with what the receptionist
 * believes they applied, and the first time anyone noticed would be a customer
 * being charged a different figure to the one they were quoted.
 *
 * The frontend already applies one at a time, so this is the backstop that
 * makes it true rather than merely likely - the same reasoning as
 * assertMayRemoveDiscounts above.
 *
 * Membership benefits are untouched: they carry no ruleId, are never removable,
 * and are an allowance rather than a discount.
 */
export function assertSingleDiscount(
  activeRules: { id: string; name: string; percentOff: string }[],
  removedRuleIds: string[],
) {
  const removed = new Set(removedRuleIds)
  const applied = activeRules.filter((r) => !removed.has(r.id))

  if (applied.length > 1) {
    throw businessRule(
      'Only one discount can be applied to a bill. Take the others off first.',
      {
        applied: applied.map((r) => ({
          ruleId: r.id, name: r.name, percentOff: r.percentOff,
        })),
      },
    )
  }
}

/**
 * A few minutes of slack on "not in the future".
 *
 * The date and time come from the owner's own clock, and a laptop running two
 * minutes fast should not refuse a bill for "today, now".
 */
const CLOCK_SKEW_MS = 5 * 60_000

/**
 * Who may enter a bill after the fact, and when it is allowed to have happened.
 *
 * Backdating moves money into a day that has already been counted, so it is an
 * Owner and Receptionist action - the same people who may remove a discount.
 * Staff, who can ring up a bill but not see the register, cannot.
 */
export function resolveBilledAt(
  ctx: Ctx,
  backdate: { date: string; time: string } | undefined,
  now = new Date(),
): { at: Date; enteredAt: Date | null } {
  if (!backdate) return { at: now, enteredAt: null }

  if (ctx.role === 'staff') {
    throw forbidden('Only a receptionist or owner can enter a bill for an earlier date.')
  }

  const at = localDateTime(backdate.date, backdate.time)

  if (Number.isNaN(at.getTime())) {
    throw businessRule('That is not a real date and time.')
  }
  if (at.getTime() > now.getTime() + CLOCK_SKEW_MS) {
    throw businessRule('A bill cannot be dated in the future.')
  }
  /*
   * THERE IS DELIBERATELY NO LIMIT ON HOW FAR BACK.
   *
   * A cap was here and was removed on the client's instruction. It only ever
   * caught a mistyped year, and it did that at the cost of refusing genuine
   * old bills - a salon catching up on a stack of missed paperwork would then
   * enter them with today's date, which is the exact outcome this feature
   * exists to prevent. A future date is still refused, because that is never
   * a missed bill.
   */

  // `at` is when the salon served the customer; `enteredAt` is when somebody
  // sat down and keyed it in. Both are true and neither substitutes for the
  // other - see the column comment on invoice.enteredAt.
  return { at, enteredAt: now }
}

/**
 * Turns "what the customer handed over" into the one column every report reads
 * plus the exact breakdown.
 *
 * TWO THINGS ARE NON-NEGOTIABLE HERE.
 *
 * The parts must sum to the bill total, to the paisa. A split that does not
 * add up is a till that will not reconcile at the end of the day, and the only
 * moment it can still be fixed is while the customer is standing there - so it
 * is refused rather than stored.
 *
 * And `paymentMethod` is always set, on a split bill as much as any other,
 * carrying the LARGEST component. Every existing filter, export and dashboard
 * groups on that column; leaving it out for split bills would quietly drop
 * them out of half the product. Ties break cash > upi > card, which is
 * arbitrary but stable - the exact figures live in `split` either way.
 */
export function resolveTender(input: {
  paymentMethod?: 'cash' | 'upi' | 'card'
  paymentSplit?: { cash: string; upi: string; card: string }
  total: string
}): { paymentMethod: 'cash' | 'upi' | 'card'; paymentSplit: PaymentSplit | null } {
  const { paymentSplit: split } = input

  if (!split) {
    if (!input.paymentMethod) throw businessRule('Choose how this bill was paid.')
    return { paymentMethod: input.paymentMethod, paymentSplit: null }
  }

  const parts = [
    { method: 'cash' as const, paise: toPaise(split.cash) },
    { method: 'upi' as const, paise: toPaise(split.upi) },
    { method: 'card' as const, paise: toPaise(split.card) },
  ]

  const sum = parts.reduce((n, p) => n + p.paise, 0)
  const total = toPaise(input.total)

  if (sum !== total) {
    throw businessRule(
      sum < total
        ? `${fromPaise(total - sum)} of this bill is still unaccounted for.`
        : `The split adds up to ${fromPaise(sum - total)} more than the bill.`,
      { total: input.total, split, given: fromPaise(sum) },
    )
  }

  const used = parts.filter((p) => p.paise > 0)

  // One method carrying the whole bill is not a split, whatever the client
  // called it. Storing it as one would make "how many bills were split" a
  // question with a wrong answer, so it collapses back to a plain payment.
  if (used.length <= 1) {
    return { paymentMethod: used[0]?.method ?? input.paymentMethod ?? 'cash', paymentSplit: null }
  }

  const largest = used.reduce((a, b) => (b.paise > a.paise ? b : a))

  return {
    paymentMethod: largest.method,
    paymentSplit: {
      cash: fromPaise(parts[0]!.paise),
      upi: fromPaise(parts[1]!.paise),
      card: fromPaise(parts[2]!.paise),
    },
  }
}

/**
 * Resolves a basket of ids into fully-priced lines.
 *
 * Prices always come from the DATABASE, never from the request. A client that
 * sends its own prices is a client that can set them to zero.
 */
async function quoteBasket(
  ctx: Ctx,
  branchId: string,
  input: { customerId?: string | null; items: BasketItem[]; removedDiscountRuleIds: string[] },
  at: Date,
): Promise<PricingResult> {
  const serviceIds = input.items.filter((i) => i.type === 'service').map((i) => i.serviceId)
  const productIds = input.items.filter((i) => i.type === 'product').map((i) => i.productId)
  const comboIds = input.items.filter((i) => i.type === 'combo').map((i) => i.comboId)
  const planIds = input.items.filter((i) => i.type === 'membership').map((i) => i.planId)

  const [services, products, combos, plans, storedRules] = await Promise.all([
    repo.loadServices(ctx, branchId, serviceIds),
    repo.loadProducts(ctx, productIds),
    repo.loadCombos(ctx, branchId, comboIds),
    repo.loadMembershipPlans(ctx, planIds),
    repo.loadDiscountRules(ctx, branchId),
  ])

  const serviceById = new Map(services.map((s) => [s.id, s]))
  const productById = new Map(products.map((p) => [p.id, p]))
  const comboById = new Map(combos.map((c) => [c.id, c]))
  const planById = new Map(plans.map((p) => [p.id, p]))

  const pricingItems: PricingItem[] = input.items.map((item) => {
    if (item.type === 'service') {
      const s = serviceById.get(item.serviceId)
      if (!s) throw new AppError('NOT_FOUND', 'One of the services is no longer available.')

      // Variable-price services ("Hair Straightening, from Rs 1499") let the
      // receptionist enter the real amount. Everything else takes its price
      // from the database - a client that sends its own price is a client that
      // can send zero.
      let listPrice = s.price
      if (s.isPriceVariable) {
        if (item.unitPrice === undefined) {
          throw businessRule(`Enter a price for ${s.name}.`, { serviceId: s.id, minimum: s.price })
        }
        if (toPaise(item.unitPrice) < toPaise(s.price)) {
          throw businessRule(
            `${s.name} starts at Rs ${s.price}.`,
            { serviceId: s.id, minimum: s.price, given: item.unitPrice },
          )
        }
        listPrice = item.unitPrice
      } else if (item.unitPrice !== undefined) {
        throw businessRule(`${s.name} has a fixed price.`, { serviceId: s.id })
      }

      return {
        kind: 'service', serviceId: s.id, name: s.name, listPrice,
        quantity: item.quantity, staffId: item.staffId ?? null, gstRate: s.gstRate,
        // The client asks for a benefit; the SERVER decides which one and what
        // it is worth, from the pool flags on the service itself.
        useBenefit: item.useBenefit ?? false,
        // Straight through. The engine keeps it out of every total; the only
        // thing that happens to it here is that it reaches the line.
        tipAmount: item.tipAmount,
        // The owner's standing offer on this service. Read from the DATABASE,
        // never from the request - a client that could send its own discount
        // could send 100%.
        discountPercent: s.discountPercent,
        isBasicHaircut: s.isBasicHaircut,
        inStandardPool: s.inStandardPool,
        inPremiumPool: s.inPremiumPool,
      }
    }
    if (item.type === 'product') {
      const p = productById.get(item.productId)
      if (!p) throw new AppError('NOT_FOUND', 'One of the products is no longer available.')
      return {
        kind: 'product', productId: p.id, name: p.name, listPrice: p.price,
        quantity: item.quantity, gstRate: p.gstRate,
      }
    }
    if (item.type === 'membership') {
      const plan = planById.get(item.planId)
      if (!plan) throw new AppError('NOT_FOUND', 'That membership is no longer on sale.')
      return {
        kind: 'membership', planId: plan.id, name: `${plan.name} Membership`,
        price: plan.price, quantity: item.quantity,
      }
    }
    const c = comboById.get(item.comboId)
    if (!c) throw new AppError('NOT_FOUND', 'That combo is no longer available.')
    return {
      kind: 'combo', comboId: c.id, name: c.name, comboPrice: c.comboPrice,
      quantity: item.quantity, staffId: item.staffId ?? null, services: c.services,
      tipAmount: item.tipAmount,
    }
  })

  const staffIds = [
    ...new Set(
      input.items
        .filter((i): i is Extract<BasketItem, { staffId?: string | null }> => 'staffId' in i)
        .map((i) => i.staffId)
        .filter((id): id is string => Boolean(id)),
    ),
  ]

  const [held, commissionRates] = await Promise.all([
    input.customerId ? repo.loadActiveMembership(ctx, input.customerId) : Promise.resolve(null),
    repo.loadCommissionRates(ctx, staffIds),
  ])

  /**
   * A plan bought on THIS bill grants its benefits on THIS bill.
   *
   * Anything else forces two invoices for one visit: join, pay, then ring up a
   * second bill to take the free haircut they just paid for. The membership
   * exists the moment it is sold, so the benefits do too.
   *
   * Only ever synthesised when the customer holds nothing already - selling to
   * an existing member is refused before this point - and only for a named
   * customer, since a membership has to belong to someone.
   */
  const sold = planIds.length > 0 ? planById.get(planIds[0]!) : undefined
  const membership: MembershipContext | null = held ?? (sold && input.customerId
    ? {
        // No row exists yet. The repo swaps in the real id once the invoice
        // transaction has created the membership.
        membershipId: PENDING_MEMBERSHIP,
        planName: sold.name,
        tier: sold.tier,
        haircutsRemaining: sold.freeHaircuts,
        standardPicksRemaining: sold.standardPicks,
        premiumPicksRemaining: sold.premiumPicks,
        haircutAllowance: sold.haircutAllowance,
        standardAllowance: sold.standardAllowance,
        premiumAllowance: sold.premiumAllowance,
        billDiscountAmount: sold.billDiscountAmount,
        billDiscountMinTotal: sold.billDiscountMinTotal,
        billDiscountUsed: false,
        discountPercent: sold.discountPercent,
        redeemedServiceIds: [],
      }
    : null)

  const activeRules = activeRulesAt(storedRules, at)
  assertSingleDiscount(activeRules, input.removedDiscountRuleIds)

  return price({
    items: pricingItems,
    activeRules,
    removedRuleIds: input.removedDiscountRuleIds,
    membership,
    commissionRates,
  })
}

export async function quote(ctx: Ctx, input: QuoteInput) {
  const branchId = resolveBranchScope(ctx, input.branchId)
  if (!branchId) throw businessRule('Choose a branch before billing.')
  assertMayRemoveDiscounts(ctx, input.removedDiscountRuleIds)

  // The same resolution the invoice uses, so a missed bill is quoted at the
  // price it would actually save at - including the role and date checks, which
  // surface here rather than after the receptionist has filled a whole basket.
  const { at } = resolveBilledAt(ctx, input.backdate)

  return quoteBasket(
    ctx,
    branchId,
    {
      customerId: input.customerId,
      items: input.items,
      removedDiscountRuleIds: input.removedDiscountRuleIds,
    },
    at,
  )
}

/** `removable` is a UI hint for the quote screen; it is not worth persisting. */
function stripRemovable(d: { removable: boolean } & Record<string, unknown>) {
  const { removable: _removable, ...rest } = d
  return rest as DiscountRecord
}

export async function createInvoice(
  ctx: Ctx,
  input: CreateInvoiceInput,
  idempotencyKey: string,
) {
  const branchId = resolveBranchScope(ctx, input.branchId)
  if (!branchId) throw businessRule('Choose a branch before billing.')
  assertMayRemoveDiscounts(ctx, input.removedDiscountRuleIds)

  /**
   * WHEN this bill happened, which is not always now.
   *
   * Everything downstream keys off `at`: which discount rules were live, when
   * a membership sold on it starts running, which day's takings it lands in.
   * A missed bill priced against today's rules would be a different bill from
   * the one the customer was actually given.
   */
  const { at, enteredAt } = resolveBilledAt(ctx, input.backdate)

  // Replay protection. A double-tap on "Generate Bill" over flaky salon wifi
  // returns the original invoice instead of billing the customer twice.
  const existing = await repo.findByIdempotencyKey(ctx, branchId, idempotencyKey)
  if (existing) {
    return { invoice: existing, replayed: true }
  }

  const priced = await quoteBasket(
    ctx,
    branchId,
    {
      customerId: input.customerId,
      items: input.items,
      removedDiscountRuleIds: input.removedDiscountRuleIds,
    },
    at,
  )

  // The price the receptionist quoted must be the price we charge.
  if (toPaise(priced.total) !== toPaise(input.expectedTotal)) {
    throw new AppError(
      'BUSINESS_RULE',
      'The price changed while this bill was open. Check the new total before charging.',
      { expected: input.expectedTotal, actual: priced.total, quote: priced },
    )
  }

  /**
   * A membership sale needs a named customer and a clear run at it.
   *
   * Checked here rather than in the pricing engine because these are questions
   * about the world - who the customer is, what they already hold - not about
   * arithmetic.
   */
  const soldPlanIds = input.items
    .filter((i) => i.type === 'membership')
    .map((i) => i.planId)

  if (soldPlanIds.length > 0) {
    if (!input.customerId) {
      throw businessRule(
        'A membership has to belong to someone. Add the customer to this bill first.',
      )
    }
    if (soldPlanIds.length > 1) {
      throw businessRule('Only one membership can be sold on a bill.')
    }
    if (await repo.hasActiveMembership(ctx, input.customerId)) {
      throw new AppError(
        'CONFLICT',
        'This customer already has an active membership.',
      )
    }
  }

  const [activeMembership, soldPlans] = await Promise.all([
    input.customerId
      ? repo.loadActiveMembership(ctx, input.customerId)
      : Promise.resolve(null),
    repo.loadMembershipPlans(ctx, soldPlanIds),
  ])

  // Sold on the day the bill happened - which is today unless it was
  // backdated - and running for the plan's own number of days from there.
  const start = todayLocal(at)
  const membershipSales = soldPlans.map((plan) => ({
    planId: plan.id,
    startDate: start,
    endDate: addDaysLocal(start, plan.durationDays),
    freeHaircuts: plan.freeHaircuts,
    standardPicks: plan.standardPicks,
    premiumPicks: plan.premiumPicks,
  }))

  const billDiscount = priced.appliedDiscounts.find((d) => d.type === 'membership')

  /**
   * Checked AFTER pricing, because the split has to add up to the total the
   * server computed - not to the one the client believed. The two are equal
   * by the time we get here (expectedTotal was compared above), but tying it
   * to `priced.total` is what keeps it true if that check ever moves.
   */
  const tender = resolveTender({
    paymentMethod: input.paymentMethod,
    paymentSplit: input.paymentSplit,
    total: priced.total,
  })

  let created
  try {
    created = await repo.createInvoice(ctx, {
    branchId,
    customerId: input.customerId ?? null,
    paymentMethod: tender.paymentMethod,
    paymentSplit: tender.paymentSplit,
    billedAt: at,
    enteredAt,
    subtotal: priced.subtotal,
    discountAmount: priced.discountAmount,
    totalAmount: priced.total,
    discountBreakdown: {
      applied: priced.appliedDiscounts.map(stripRemovable),
      removed: priced.removedDiscounts.map(stripRemovable),
    },
      idempotencyKey,
      lines: priced.lines,
      membershipId: activeMembership?.membershipId ?? null,
      benefitsUsed: priced.benefitsUsed,
      billDiscountUsed: billDiscount ? billDiscount.amount : null,
      // No membership held, but benefits were spent: they came from the plan
      // being sold on this bill, and belong to the row the repo is about to
      // create.
      benefitsFromSale: !activeMembership && membershipSales.length > 0,
      membershipSales,
    })
  } catch (err) {
    // Two identical requests can both pass the check above before either
    // inserts. The unique index is the real arbiter - the loser re-reads the
    // winner's invoice instead of surfacing a 500 to a receptionist with a
    // customer standing in front of them.
    if (isUniqueViolation(err, 'invoice_idempotency_uq')) {
      const winner = await repo.findByIdempotencyKey(ctx, branchId, idempotencyKey)
      if (winner) return { invoice: winner, replayed: true }
    }
    throw err
  }

  // Recompute the customer's segment now, not overnight. Billing already
  // updated their visit count; without this the receptionist sees "New" on
  // someone who just became "Regular", and an owner looking at the customer
  // list sees stale badges all day.
  //
  // Deliberately outside the invoice transaction and deliberately swallowed:
  // a segmentation hiccup must never fail a bill with a customer standing at
  // the counter. The nightly re-categorisation job is the backstop.
  if (created.customerId) {
    try {
      await resegment(ctx, created.customerId)
    } catch (err) {
      logger.warn({ err, customerId: created.customerId }, 'post-billing resegment failed')
    }

    /*
     * Bill + Google review link. enqueue() never throws - a queue problem must
     * not become a failed bill.
     *
     * NOT SENT FOR A BACKDATED BILL. The message thanks somebody for a visit
     * and asks them to review it; arriving nine days late it reads as a
     * mistake at best, and the review link points at a visit the customer has
     * long since stopped thinking about. A missed bill is bookkeeping, and
     * bookkeeping does not message the customer.
     */
    /*
     * AND NOT AT ALL WHILE WHATSAPP IS UNCONFIGURED.
     *
     * The worker for this queue is only registered once credentials exist, so
     * enqueuing without them would write a job nobody ever fetches - one row
     * per bill, forever, in a table that is never swept because the jobs never
     * complete. The same check gates the worker, so the two cannot disagree.
     */
    if (!enteredAt && whatsappConfigured()) {
      await enqueue(QUEUE.POST_BILLING_WHATSAPP, { invoiceId: created.id })
    }
  }

  /**
   * A bill entered into a month that has already closed reopens that month's
   * rollup.
   *
   * staff_performance is frozen so a backdated VOID cannot quietly shrink
   * commission somebody has already been handed. A missed bill is the opposite
   * case: the work was done, the month it belongs to is the month it should be
   * counted in, and leaving the rollup alone would mean the stylist is never
   * credited for it anywhere. The client's call, and it holds because nothing
   * here pays anyone - the payout sheet is a record the owner settles from by
   * hand, so a corrected figure is a better one.
   *
   * Idempotent (calculateLeaderboard upserts) and enqueued rather than awaited,
   * so a recompute can never be the reason a bill fails.
   */
  if (enteredAt) {
    const billed = localDateParts(at)
    const open = currentMonth()
    const isClosed =
      billed.year < open.year ||
      (billed.year === open.year && billed.month < open.month)

    if (isClosed) {
      await enqueue(QUEUE.CALCULATE_LEADERBOARD, {
        year: billed.year, month: billed.month,
      })
    }
  }

  return { invoice: created, replayed: false }
}

export async function listInvoices(ctx: Ctx, query: {
  page: number; pageSize: number; from?: string; to?: string
  paymentMethod?: 'cash' | 'upi' | 'card'; status?: 'completed' | 'voided'; branchId?: string
  search?: string; staffId?: string
}) {
  const branchId = resolveBranchScope(ctx, query.branchId)

  /**
   * Both ends are read in SALON time, and `to` is INCLUSIVE of the day chosen.
   *
   * The picker offers a day, so the person using it means the whole of that
   * day. Expressing it as a half-open range up to the start of the next local
   * day is what makes "31 August to 31 August" return the 31st, rather than
   * nothing at all.
   */
  return repo.listInvoices(ctx, {
    ...query,
    branchId,
    from: query.from ? localDayStart(query.from) : undefined,
    to: query.to ? localDayStart(addDaysLocal(query.to, 1)) : undefined,
  })
}

export async function getInvoice(ctx: Ctx, id: string) {
  const found = await repo.getInvoice(ctx, id)
  if (!found) throw new AppError('NOT_FOUND', 'Invoice not found.')
  return found
}

/**
 * Pulls the branch logo for the bill header.
 *
 * Never throws and never blocks for long: a slow or broken logo host must cost
 * the customer a logo, not their receipt.
 *
 * THE URL COMES FROM AN OWNER, so it is fetched through safeFetch rather than
 * fetch. A plain fetch here was server-side request forgery: point logoUrl at
 * the cloud metadata endpoint and this would retrieve it and draw the response
 * into a PDF the same Owner could then download. See lib/safe-fetch.ts.
 */
async function fetchLogo(settings: unknown): Promise<Buffer | null> {
  const url = (settings as { logoUrl?: string } | null)?.logoUrl
  if (!url) return null

  const result = await safeFetch(url, {
    maxBytes: 2_000_000,
    timeoutMs: 3_000,
    // It is going to be drawn as an image, so anything else is either a
    // mistake or an attempt to read something that is not an image.
    allowedContentTypes: ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'],
  })

  if (!result.ok) {
    logger.warn({ reason: result.reason }, 'branch logo not fetched')
    return null
  }
  return result.body
}

export async function invoicePdf(ctx: Ctx, id: string) {
  const found = await repo.getInvoiceForPdf(ctx, id)
  if (!found) throw new AppError('NOT_FOUND', 'Invoice not found.')

  const data: InvoicePdfData = {
    invoiceNumber: found.invoice.invoiceNumber,
    createdAt: found.invoice.createdAt,
    status: found.invoice.status,
    branch: {
      name: found.branchName, code: found.branchCode,
      address: found.branchAddress, phone: found.branchPhone,
    },
    franchiseName: found.franchiseName,
    customer: found.customerName
      ? { name: found.customerName, phone: found.customerPhone! }
      : null,
    lines: found.lines,
    subtotal: found.invoice.subtotal,
    discountBreakdown: found.invoice.discountBreakdown,
    discountAmount: found.invoice.discountAmount,
    totalAmount: found.invoice.totalAmount,
    paymentMethod: found.invoice.paymentMethod,
    paymentSplit: found.invoice.paymentSplit,
    googleReviewUrl: found.googleReviewUrl,
    logo: await fetchLogo(found.branchSettings),
  }

  // Never hand a customer a bill whose lines do not add up to its total.
  assertPdfTotalsAgree(data)

  return { filename: `${found.invoice.invoiceNumber}.pdf`, doc: renderInvoicePdf(data) }
}

export async function voidInvoice(ctx: Ctx, id: string, reason: string) {
  return repo.voidInvoice(ctx, id, reason)
}
