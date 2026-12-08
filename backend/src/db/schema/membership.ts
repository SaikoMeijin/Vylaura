import {
  pgTable, uuid, text, integer, boolean, numeric, date, timestamp, index, uniqueIndex,
} from 'drizzle-orm/pg-core'
import { membershipBenefitKind, membershipStatus, membershipTier } from './enums.js'
import { franchise, branch } from './core.js'
import { customer } from './customer.js'
import { service } from './catalog.js'
import { invoice, invoiceItem } from './billing.js'

import { timestamps, softDelete } from './_shared.js'

/**
 * MEMBERSHIP, v2 - benefit-based, not a blanket discount.
 *
 * The old model sold a percentage off everything. It was replaced outright
 * because it paid the customer most when they bought the salon's highest-margin
 * work, and gave them nothing on the day they joined. This model does the
 * opposite: a free basic haircut is the reason to join and the reason to come
 * back, and every other benefit is an ALLOWANCE rather than a free pass.
 *
 * There is deliberately no percentage column here. If one reappears, the whole
 * point has been undone.
 *
 * NOTE: loyalty points remain absent, as before.
 */
export const membershipPlan = pgTable('membership_plan', {
  id: uuid('id').primaryKey().defaultRandom(),
  franchiseId: uuid('franchise_id').notNull().references(() => franchise.id),
  tier: membershipTier('tier').notNull(),
  name: text('name').notNull(),
  price: numeric('price', { precision: 10, scale: 2 }).notNull(),

  /**
   * DAYS, not months. Every tier is 60 days - a window short enough that the
   * customer has to come back soon to get their value, which is the entire
   * mechanism. Months would have made "60 days" un-expressible.
   */
  durationDays: integer('duration_days').notNull().default(60),

  /**
   * A FLAT PERCENTAGE OFF, as an ALTERNATIVE to the allowance model.
   *
   * Zero on every tier this product shipped with, and zero is the setting that
   * keeps the original behaviour. It exists because not every salon wants the
   * allowance model: some sell a plain "twenty percent off everything" card,
   * and telling those salons the product cannot do it is a worse answer than
   * supporting both.
   *
   * WHY THE ALLOWANCE MODEL WAS PREFERRED, so the trade-off is visible to
   * whoever configures this: a blanket percentage is most generous on the most
   * expensive work. A member taking a Rs 4,000 treatment costs the salon Rs 800
   * at twenty percent, every single time, with no ceiling. Allowances cap the
   * exposure at what was sold. A salon choosing a percentage should choose the
   * number knowing that.
   *
   * PRECEDENCE, when this is set above zero:
   *   - Allowances still apply FIRST. The percentage bites on what is left.
   *   - The one-time bill discount is IGNORED. They are alternatives, not a
   *     pair, and stacking them would be two membership benefits on one bill.
   *   - Rule discounts (off-peak, seasonal) do NOT stack with it, exactly as
   *     they do not stack with the bill discount.
   */
  discountPercent: numeric('discount_percent', { precision: 5, scale: 2 })
    .notNull().default('0'),

  /** How many of each benefit the tier grants at purchase. */
  freeHaircuts: integer('free_haircuts').notNull().default(0),
  standardPicks: integer('standard_picks').notNull().default(0),
  premiumPicks: integer('premium_picks').notNull().default(0),

  /**
   * What the membership COVERS on one redemption. Anything above it is paid by
   * the customer.
   *
   * This is the profitability guard. A Rs 299 haircut allowance against a
   * Rs 999 butterfly cut means the member still pays Rs 700 - they get a real
   * benefit, and the advanced cut stays worth selling.
   */
  haircutAllowance: numeric('haircut_allowance', { precision: 10, scale: 2 })
    .notNull().default('299.00'),
  standardAllowance: numeric('standard_allowance', { precision: 10, scale: 2 })
    .notNull().default('199.00'),
  premiumAllowance: numeric('premium_allowance', { precision: 10, scale: 2 })
    .notNull().default('349.00'),

  /**
   * Royal's one-time Rs 300 off a single bill of Rs 749 or more.
   *
   * The threshold is measured on the SUBTOTAL - what the customer ordered -
   * not on what is left after their haircut and picks come off. Measuring it
   * after would withdraw the benefit precisely when a member used the rest of
   * their membership, and would make the "Rs 99 more to unlock" prompt lie.
   *
   * Zero on the tiers that do not carry it.
   */
  billDiscountAmount: numeric('bill_discount_amount', { precision: 10, scale: 2 })
    .notNull().default('0'),
  billDiscountMinTotal: numeric('bill_discount_min_total', { precision: 10, scale: 2 })
    .notNull().default('0'),

  /** Drives the MOST POPULAR flag on the tier cards. Gold, by design. */
  isMostPopular: boolean('is_most_popular').notNull().default(false),

  isActive: boolean('is_active').notNull().default(true),
  ...timestamps,
  ...softDelete,
}, (t) => [
  uniqueIndex('membership_plan_tier_uq').on(t.franchiseId, t.tier),
])

/**
 * One customer's membership.
 *
 * The remaining counters are the fast read the billing screen needs; the
 * redemption ledger below is the truth they are derived from. Both move in the
 * same transaction as the invoice.
 */
export const membership = pgTable('membership', {
  id: uuid('id').primaryKey().defaultRandom(),
  customerId: uuid('customer_id').notNull().references(() => customer.id),
  planId: uuid('plan_id').notNull().references(() => membershipPlan.id),
  /** Where it was sold. The membership itself is valid franchise-wide. */
  branchId: uuid('branch_id').notNull().references(() => branch.id),
  /** Set when the plan was sold on a bill rather than backfilled. */
  invoiceId: uuid('invoice_id').references(() => invoice.id),
  status: membershipStatus('status').notNull().default('active'),
  startDate: date('start_date').notNull(),
  endDate: date('end_date').notNull(),

  /**
   * Copied from the plan at purchase, then decremented. Copying rather than
   * reading the plan live means editing a plan never changes what an existing
   * member was sold.
   *
   * Benefits are NOT chosen at purchase - these are credits the customer spends
   * whenever they come in. Nobody knows on day one what they will want in
   * eight weeks, and the ledger still enforces one service per pick.
   */
  haircutsRemaining: integer('haircuts_remaining').notNull().default(0),
  standardPicksRemaining: integer('standard_picks_remaining').notNull().default(0),
  premiumPicksRemaining: integer('premium_picks_remaining').notNull().default(0),
  /** Royal's Rs 300, once per membership. */
  billDiscountUsed: boolean('bill_discount_used').notNull().default(false),

  /**
   * When a renewal reminder was sent for this membership.
   *
   * Set once a campaign to the "recently expired" audience has actually
   * reached the customer. That audience then excludes them, so an owner
   * working through lapsed members does not message the same person twice
   * next week and does not have to keep a list on paper of who they have
   * already chased.
   */
  renewalReminderSentAt: timestamp('renewal_reminder_sent_at', { withTimezone: true }),
  ...timestamps,
}, (t) => [
  index('membership_customer_idx').on(t.customerId, t.status),
  index('membership_end_date_idx').on(t.status, t.endDate),
])

/**
 * Every benefit ever spent, one row each.
 *
 * Counters alone could not answer two questions the rules demand: "has this
 * customer already used their pick on THIS service" (the same benefit cannot be
 * taken twice), and "what exactly do we give back when this invoice is voided".
 * Both are lookups here.
 *
 * Append-only in normal use; rows are deleted only by a void, in the same
 * transaction that restores the counters.
 */
export const membershipRedemption = pgTable('membership_redemption', {
  id: uuid('id').primaryKey().defaultRandom(),
  membershipId: uuid('membership_id').notNull().references(() => membership.id),
  invoiceId: uuid('invoice_id').notNull().references(() => invoice.id),
  /** Null for the bill-level Rs 300, which belongs to no single line. */
  invoiceItemId: uuid('invoice_item_id').references(() => invoiceItem.id),
  kind: membershipBenefitKind('kind').notNull(),
  /** Which service the pick was spent on. Null for the bill discount. */
  serviceId: uuid('service_id').references(() => service.id),
  /** What the membership actually covered, after the allowance cap. */
  amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
  ...timestamps,
}, (t) => [
  index('membership_redemption_membership_idx').on(t.membershipId, t.kind),
  index('membership_redemption_invoice_idx').on(t.invoiceId),
])
