import {
  pgTable, uuid, text, integer, boolean, numeric, timestamp, index, uniqueIndex,
} from 'drizzle-orm/pg-core'
import { gender, customerCategory } from './enums.js'
import { franchise } from './core.js'
import { timestamps, softDelete } from './_shared.js'

/**
 * Franchise-level: the same phone number is the same person at every branch.
 *
 * NOTE: customer_visit from the original plan is gone. Every field it held was
 * derivable from `invoice`, and duplicated state drifts. Visit history is a
 * query against invoice; the counters below are maintained inside the same
 * transaction that writes the invoice.
 */
export const customer = pgTable('customer', {
  id: uuid('id').primaryKey().defaultRandom(),
  franchiseId: uuid('franchise_id').notNull().references(() => franchise.id),
  name: text('name').notNull(),
  /**
   * Exactly 10 digits. NORMALISE ON WRITE - strip non-digits, strip a leading
   * 0 or 91, then validate. Without this you get three customer records for
   * one person the first week a receptionist types fast. `91` is prepended
   * only at the moment of calling the WhatsApp API.
   */
  phone: text('phone').notNull(),
  gender: gender('gender').notNull(),
  /** Value tier. Recomputed by the nightly re-categorisation job. */
  category: customerCategory('category').notNull().default('new'),
  /**
   * Lapsed flag, INDEPENDENT of category - false after 3 months with no visit.
   * Keeping these separate is what lets an owner find lapsed regulars, which
   * is exactly who a win-back campaign should target.
   */
  isActive: boolean('is_active').notNull().default(true),
  totalVisits: integer('total_visits').notNull().default(0),
  totalSpent: numeric('total_spent', { precision: 12, scale: 2 }).notNull().default('0'),
  firstVisitAt: timestamp('first_visit_at', { withTimezone: true }),
  lastVisitAt: timestamp('last_visit_at', { withTimezone: true }),
  /**
   * Set when identity was severed, either on request or by the retention job.
   *
   * Erasing a customer cannot mean deleting the row: `invoice.customer_id`
   * references it, books of account are retained under obligations that have
   * nothing to do with data protection, and a deleted customer would either
   * orphan the bill or silently rewrite last year's revenue. So the row stays
   * and the person does not - name, phone and gender are overwritten with
   * values carrying no information about who it was.
   *
   * ONE WAY. Nothing stores the original values and no code path restores
   * them. That is the point.
   */
  anonymisedAt: timestamp('anonymised_at', { withTimezone: true }),
  /**
   * Set when this customer asked to stop receiving marketing messages.
   *
   * WhatsApp campaigns are the only processing in this system that rests on
   * consent rather than on performing the service the customer asked for, so
   * this is what withdrawing consent actually MEANS here. `audienceFor()`
   * excludes anyone with a value set, which is the one place it has to be
   * honoured - a flag nothing reads would be worse than no flag at all.
   *
   * A timestamp rather than a boolean, because "when did they opt out" is the
   * question asked afterwards and a boolean cannot answer it.
   *
   * DOES NOT cover the bill message sent after a purchase. That is the receipt
   * for a transaction the customer just made, not marketing. Whether the Google
   * review request riding along with it should be covered too is a business
   * decision, recorded in docs/runbooks.md.
   */
  marketingOptOutAt: timestamp('marketing_opt_out_at', { withTimezone: true }),
  /**
   * When this customer AFFIRMATIVELY agreed to receive marketing on WhatsApp,
   * and how that was obtained.
   *
   * Meta's Business Messaging Policy requires the sender to hold evidence that
   * the individual opted in before any marketing is sent - and giving a phone
   * number at the counter is explicitly NOT opt-in under that policy. Without
   * this field the platform could only record refusals, so "we have their
   * number" was doing the work of consent, which is the fastest route to a
   * restricted WhatsApp number.
   *
   * STATUS IS DERIVED, never stored twice: an opt-out always wins, then an
   * opt-in, otherwise unknown. See `marketingStatus()` in customer.repo.ts.
   */
  marketingOptInAt: timestamp('marketing_opt_in_at', { withTimezone: true }),
  /** 'counter' | 'wa_inbound' | 'import'. Free text so a new route needs no migration. */
  marketingOptInSource: text('marketing_opt_in_source'),
  ...timestamps,
  ...softDelete,
}, (t) => [
  uniqueIndex('customer_franchise_phone_uq').on(t.franchiseId, t.phone),
  index('customer_category_idx').on(t.franchiseId, t.category),
  index('customer_last_visit_idx').on(t.franchiseId, t.lastVisitAt),
  index('customer_name_idx').on(t.franchiseId, t.name),
  /** Finding what is due for erasure, and proving afterwards that it happened. */
  index('customer_anonymised_idx').on(t.franchiseId, t.anonymisedAt),
])
