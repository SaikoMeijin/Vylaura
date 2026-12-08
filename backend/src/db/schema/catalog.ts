import {
  pgTable, uuid, text, integer, boolean, numeric, time, date, index, uniqueIndex,
} from 'drizzle-orm/pg-core'
import { discountRuleType, serviceGender } from './enums.js'
import { franchise, branch } from './core.js'
import { timestamps, softDelete } from './_shared.js'

/**
 * Categories are a per-franchise lookup table, not an enum.
 *
 * An enum would mean a database migration every time a salon adds "Nail Art" -
 * and the whole premise of this product is that selling to a new franchise is
 * adding rows, not shipping code. Owners manage their own list.
 */
export const serviceCategory = pgTable('service_category', {
  id: uuid('id').primaryKey().defaultRandom(),
  franchiseId: uuid('franchise_id').notNull().references(() => franchise.id),
  name: text('name').notNull(),
  /** Controls display order on the billing screen and the services page. */
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  ...timestamps,
  ...softDelete,
}, (t) => [
  uniqueIndex('service_category_name_uq').on(t.franchiseId, t.name),
])

export const service = pgTable('service', {
  id: uuid('id').primaryKey().defaultRandom(),
  franchiseId: uuid('franchise_id').notNull().references(() => franchise.id),
  /** NULL = offered at every branch in the franchise. */
  branchId: uuid('branch_id').references(() => branch.id),
  name: text('name').notNull(),
  categoryId: uuid('category_id').notNull().references(() => serviceCategory.id),
  /** male | female | unisex - drives the billing screen filter. */
  gender: serviceGender('gender').notNull().default('unisex'),
  /** GST-INCLUSIVE. Exactly what the customer is charged. No tax added at billing. */
  price: numeric('price', { precision: 10, scale: 2 }).notNull(),
  /**
   * True for menu items priced "starting at" - straightening, perming, and
   * anything that depends on hair length. The receptionist types the actual
   * amount at billing; `price` becomes the enforced minimum.
   */
  isPriceVariable: boolean('is_price_variable').notNull().default(false),
  /**
   * Stored but not shown anywhere in v1. Lets you print a compliant tax
   * invoice later as pure display maths - base = price / (1 + rate/100) -
   * with no repricing and no backfill across a year of existing invoices.
   */
  gstRate: numeric('gst_rate', { precision: 5, scale: 2 }).notNull().default('18.00'),

  /**
   * A standing discount on THIS service, set by the owner. "0.00" = none,
   * which is every service until somebody says otherwise.
   *
   * It applies automatically whenever the service is billed, and it SUPPRESSES
   * rule discounts (off-peak, seasonal) on its own line - the client's
   * decision, and the one consistent with the single-discount rule the rest of
   * billing enforces. A customer never gets two discounts on one item; other
   * lines on the same bill still take the rule discount normally.
   *
   * Commission follows it down, because a discount is money the salon chose to
   * give away. A membership ALLOWANCE still comes off first and is unaffected:
   * an allowance is money the customer already paid.
   */
  discountPercent: numeric('discount_percent', { precision: 5, scale: 2 })
    .notNull().default('0.00'),

  /**
   * MEMBERSHIP BENEFIT POOLS.
   *
   * These cannot be derived from the category. "Haircut & Styling" holds
   * everything from a Rs 149 kids cut to a Rs 2,499 perm, and a Rs 199 hair
   * wash that is not a haircut at all - so which services a membership covers
   * has to be stated per service, by the owner, on the Services page.
   *
   * The two pools are INDEPENDENT, not one exclusive field: D-Tan is a
   * standard benefit on Silver and Gold and a premium one on Royal, so it sits
   * in both.
   *
   * A membership never makes a service outright free. It covers the tier's
   * allowance and the customer pays any difference, which is what keeps
   * keratin, colour and bridal work revenue-generating.
   */
  isBasicHaircut: boolean('is_basic_haircut').notNull().default(false),
  inStandardPool: boolean('in_standard_pool').notNull().default(false),
  inPremiumPool: boolean('in_premium_pool').notNull().default(false),

  isActive: boolean('is_active').notNull().default(true),
  ...timestamps,
  ...softDelete,
}, (t) => [
  index('service_franchise_idx').on(t.franchiseId),
  index('service_branch_idx').on(t.branchId),
  index('service_category_idx').on(t.categoryId),
  index('service_gender_idx').on(t.franchiseId, t.gender),
])

export const serviceCombo = pgTable('service_combo', {
  id: uuid('id').primaryKey().defaultRandom(),
  franchiseId: uuid('franchise_id').notNull().references(() => franchise.id),
  branchId: uuid('branch_id').references(() => branch.id),
  name: text('name').notNull(),
  gender: serviceGender('gender').notNull().default('unisex'),
  /** GST-inclusive bundle price, below the sum of the individual services. */
  comboPrice: numeric('combo_price', { precision: 10, scale: 2 }).notNull(),
  isActive: boolean('is_active').notNull().default(true),
  ...timestamps,
  ...softDelete,
})

export const serviceComboItem = pgTable('service_combo_item', {
  id: uuid('id').primaryKey().defaultRandom(),
  comboId: uuid('combo_id').notNull().references(() => serviceCombo.id),
  serviceId: uuid('service_id').notNull().references(() => service.id),
  quantity: integer('quantity').notNull().default(1),
}, (t) => [
  index('combo_item_combo_idx').on(t.comboId),
])

/**
 * NEW TABLE - the original plan had nowhere to put these. Off-peak windows and
 * seasonal offers were going to live in the branch_settings key/value table,
 * but a rule needs a start date, end date, weekday set, time window, and a
 * percentage. That is a table, not a settings string.
 *
 * Applied automatically at billing; the receptionist may always remove it.
 */
export const discountRule = pgTable('discount_rule', {
  id: uuid('id').primaryKey().defaultRandom(),
  franchiseId: uuid('franchise_id').notNull().references(() => franchise.id),
  /** NULL = applies at every branch. */
  branchId: uuid('branch_id').references(() => branch.id),
  type: discountRuleType('type').notNull(),
  name: text('name').notNull(),
  percentOff: numeric('percent_off', { precision: 5, scale: 2 }).notNull(),
  /** off_peak: 0=Sunday .. 6=Saturday. NULL = every day. */
  daysOfWeek: integer('days_of_week').array(),
  /** off_peak: local time window, e.g. 13:00 to 16:00. */
  startTime: time('start_time'),
  endTime: time('end_time'),
  /** seasonal: validity window. */
  startsOn: date('starts_on'),
  endsOn: date('ends_on'),
  isActive: boolean('is_active').notNull().default(true),
  ...timestamps,
  ...softDelete,
}, (t) => [
  index('discount_rule_branch_idx').on(t.branchId, t.isActive),
])
