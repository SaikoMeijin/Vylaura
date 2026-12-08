import { sql } from 'drizzle-orm'
import {
  pgTable, uuid, text, integer, numeric, timestamp, jsonb, index, uniqueIndex,
} from 'drizzle-orm/pg-core'
import { paymentMethod, invoiceStatus, invoiceItemType } from './enums.js'
import { franchise, branch, appUser, staff } from './core.js'
import { customer } from './customer.js'
import { service, serviceCombo } from './catalog.js'
import { product } from './inventory.js'
import { timestamps } from './_shared.js'

/** One discount, recorded as it stood at billing time. */
export type DiscountRecord = {
  ruleId: string | null
  name: string
  /** 'service' is a standing discount set on the service itself. */
  type: 'off_peak' | 'seasonal' | 'membership' | 'service'
  percentOff: string
  amount: string
}

export type DiscountBreakdown = {
  applied: DiscountRecord[]
  /** Rules that would have applied, but the receptionist switched them off. */
  removed: DiscountRecord[]
}

/**
 * A bill settled with more than one payment method, recorded per method.
 *
 * Some customers pay part in notes and the rest by UPI. The three amounts must
 * sum to `totalAmount` EXACTLY - the service refuses anything else rather than
 * storing a split that does not reconcile, because a till that is out by a
 * rupee is indistinguishable from a till that has been skimmed, and only one of
 * those is worth investigating.
 *
 * NULL is the normal case: one method paid the whole bill and `paymentMethod`
 * already says which. When this IS set, `paymentMethod` carries the LARGEST
 * component, so every existing filter, report and screen that reads a single
 * method keeps working and simply reads the dominant one.
 *
 * TIPS ARE NOT IN HERE. A tip is not part of the bill total, so it is not part
 * of what the split has to reconcile against. See invoiceItem.tipAmount.
 */
export type PaymentSplit = {
  cash: string
  upi: string
  card: string
}

/**
 * No soft delete here on purpose - a mistake is VOIDED, not deleted, and a
 * voided invoice must stay visible in the register. Voiding reverses stock,
 * customer counters, and staff performance.
 */
export const invoice = pgTable('invoice', {
  id: uuid('id').primaryKey().defaultRandom(),
  franchiseId: uuid('franchise_id').notNull().references(() => franchise.id),
  branchId: uuid('branch_id').notNull().references(() => branch.id),
  /** NULL = anonymous walk-in who declined to give a phone number. */
  customerId: uuid('customer_id').references(() => customer.id),
  /** Branch-scoped, from next_invoice_number(). e.g. "MUM01-000123". */
  invoiceNumber: text('invoice_number').notNull(),
  /** Who rang it up - NOT who performed the service. That is per line item. */
  createdBy: uuid('created_by').notNull().references(() => appUser.id),

  subtotal: numeric('subtotal', { precision: 12, scale: 2 }).notNull(),
  discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
  paymentMethod: paymentMethod('payment_method').notNull(),

  /**
   * Set only when one bill was settled with more than one method. NULL means
   * `paymentMethod` above paid all of it, which is almost every bill.
   */
  paymentSplit: jsonb('payment_split').$type<PaymentSplit>(),

  /**
   * What was discounted, and what was declined - frozen at billing time.
   *
   * `applied` answers "why is this bill 15% off". `removed` answers the harder
   * question: whether the off-peak window had simply closed, or the
   * receptionist chose to take it off. Without this an owner cannot tell those
   * apart, and Reports can never say what discounting actually costs.
   */
  discountBreakdown: jsonb('discount_breakdown')
    .$type<DiscountBreakdown>()
    .notNull()
    .default(sql`'{"applied":[],"removed":[]}'::jsonb`),

  status: invoiceStatus('status').notNull().default('completed'),
  voidedBy: uuid('voided_by').references(() => appUser.id),
  voidedAt: timestamp('voided_at', { withTimezone: true }),
  voidReason: text('void_reason'),

  /**
   * Client-generated. Stops a double-tap on "Generate Bill" over flaky salon
   * wifi from producing two invoices, two stock deductions, and two billed
   * WhatsApp messages. Sent as an Idempotency-Key header.
   */
  idempotencyKey: text('idempotency_key'),

  /**
   * When a BACKDATED bill was actually keyed in.
   *
   * A missed bill is entered with the date and time it really happened, and
   * that instant goes into `createdAt` - otherwise it lands in the wrong day's
   * takings and the wrong month's payout, which is the entire point of
   * entering it. That overwrite loses the one fact an auditor asks for first:
   * when did somebody type this in. So it is kept here.
   *
   * NULL on every bill rung up as it happened. NOT NULL is exactly the set of
   * bills entered after the fact, which is also how they are recognised
   * downstream - a backdated bill sends no WhatsApp receipt, because the
   * customer left days ago.
   */
  enteredAt: timestamp('entered_at', { withTimezone: true }),

  ...timestamps,
}, (t) => [
  uniqueIndex('invoice_branch_number_uq').on(t.branchId, t.invoiceNumber),
  uniqueIndex('invoice_idempotency_uq').on(t.branchId, t.idempotencyKey),
  index('invoice_branch_created_idx').on(t.branchId, t.createdAt),
  index('invoice_customer_idx').on(t.customerId, t.createdAt),
  index('invoice_status_idx').on(t.branchId, t.status),
])

export const invoiceItem = pgTable('invoice_item', {
  id: uuid('id').primaryKey().defaultRandom(),
  invoiceId: uuid('invoice_id').notNull().references(() => invoice.id),
  itemType: invoiceItemType('item_type').notNull(),

  /**
   * Real FKs to the catalogue - exactly one is set, matching itemType.
   * The original plan stored only a name string, which makes the required
   * "most sold, least sold, NOT SOLD AT ALL" report impossible: finding what
   * never sold needs a LEFT JOIN from the catalogue, and you cannot join to
   * a name.
   */
  serviceId: uuid('service_id').references(() => service.id),
  productId: uuid('product_id').references(() => product.id),
  comboId: uuid('combo_id').references(() => serviceCombo.id),
  /**
   * Set on a 'membership' line. Selling a plan is a real sale and belongs in
   * revenue - it used to be taken off-book at the counter, which meant it
   * never reached a report.
   */
  membershipPlanId: uuid('membership_plan_id'),

  /** Snapshot of the name at billing time. Survives a later rename. */
  name: text('name').notNull(),
  /** Who performed it. NULL for products. */
  staffId: uuid('staff_id').references(() => staff.id),

  quantity: integer('quantity').notNull().default(1),
  unitPrice: numeric('unit_price', { precision: 10, scale: 2 }).notNull(),
  discountAmount: numeric('discount_amount', { precision: 10, scale: 2 }).notNull().default('0'),
  /**
   * What a membership benefit covered on this line, kept SEPARATE from
   * discountAmount on purpose.
   *
   * An allowance is not a discount. Folding the two together would inflate
   * every "what did discounting cost us" figure in Reports with money the
   * salon was always going to forgo under a plan the customer paid for - and
   * would leave the line unable to explain why a Rs 999 cut totalled Rs 700.
   */
  benefitAmount: numeric('benefit_amount', { precision: 10, scale: 2 }).notNull().default('0'),
  lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull(),
  /** Snapshot, so a later rate change does not rewrite history. */
  gstRate: numeric('gst_rate', { precision: 5, scale: 2 }).notNull().default('18.00'),

  /**
   * DECISION: 5% of lineTotal - i.e. POST-discount, what the customer actually
   * paid. Frozen at billing time so a later rate change never rewrites what
   * someone has already been paid. Always 0 for products.
   *
   * Combo lines: the combo price is allocated across its services in
   * proportion to their individual list prices, then commission is taken on
   * each resulting share.
   */
  commissionAmount: numeric('commission_amount', { precision: 10, scale: 2 })
    .notNull().default('0'),

  /**
   * A tip, handed to the person on this line. NOT part of the bill.
   *
   * Deliberately outside subtotal, discountAmount, lineTotal and the invoice
   * total: a tip is the customer's money moving to the stylist, not the
   * salon's revenue. Folding it in would inflate every revenue figure and
   * every report, and - worst - the commission base, so the salon would end up
   * paying a percentage of a tip it never received.
   *
   * It sits on the LINE rather than the invoice so it can be attributed to the
   * staff member who earned it. Products carry no staff and so never a tip.
   */
  tipAmount: numeric('tip_amount', { precision: 10, scale: 2 }).notNull().default('0'),
}, (t) => [
  index('invoice_item_invoice_idx').on(t.invoiceId),
  index('invoice_item_staff_idx').on(t.staffId),
  index('invoice_item_service_idx').on(t.serviceId),
  index('invoice_item_product_idx').on(t.productId),
  index('invoice_item_membership_plan_idx').on(t.membershipPlanId),
])

/**
 * Monthly rollup, written by the 1st-of-month job. Once a month closes these
 * rows are FROZEN - otherwise voiding a backdated invoice silently changes
 * commission you have already paid out.
 */
export const staffPerformance = pgTable('staff_performance', {
  id: uuid('id').primaryKey().defaultRandom(),
  staffId: uuid('staff_id').notNull().references(() => staff.id),
  branchId: uuid('branch_id').notNull().references(() => branch.id),
  year: integer('year').notNull(),
  month: integer('month').notNull(),
  serviceRevenue: numeric('service_revenue', { precision: 12, scale: 2 }).notNull().default('0'),
  productSales: numeric('product_sales', { precision: 12, scale: 2 }).notNull().default('0'),
  clientsServed: integer('clients_served').notNull().default(0),
  commissionEarned: numeric('commission_earned', { precision: 12, scale: 2 }).notNull().default('0'),
  /**
   * Tips taken in the month. Frozen with the rest of the rollup so a closed
   * month keeps reading the figure the live query gave while it was open.
   *
   * NOT part of the ranking. A leaderboard ranked on tips would reward whoever
   * served the most generous customers rather than whoever did the most work.
   */
  tipsEarned: numeric('tips_earned', { precision: 12, scale: 2 }).notNull().default('0'),
  /** Leaderboard position, ranked on serviceRevenue + productSales. */
  rank: integer('rank'),
  ...timestamps,
}, (t) => [
  uniqueIndex('staff_perf_uq').on(t.staffId, t.year, t.month),
  index('staff_perf_branch_period_idx').on(t.branchId, t.year, t.month),
])
