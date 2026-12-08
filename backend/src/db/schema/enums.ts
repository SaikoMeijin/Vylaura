import { pgEnum } from 'drizzle-orm/pg-core'

/** Set by an admin only. Users can never see or change their own role. */
export const userRole = pgEnum('user_role', [
  'super_owner',
  'owner',
  'receptionist',
  'staff',
])

export const gender = pgEnum('gender', ['male', 'female'])

/**
 * Who a service is for. The menu is split Men's / Women's, but skincare,
 * massages and nail care are unisex - so the billing screen filters to
 * (customer gender + unisex) rather than showing all ~150 services at once.
 */
export const serviceGender = pgEnum('service_gender', ['male', 'female', 'unisex'])

/**
 * How often somebody comes in. Deliberately has no 'inactive' member -
 * lapsed-ness lives in customer.is_active, so a Regular who stopped coming
 * still reads as "Regular · Inactive" and can be targeted by a win-back
 * campaign.
 *
 * 'vip' IS RETIRED. Value is expressed by the MEMBERSHIP TIER a customer
 * holds, which says something a visit count never could. The value stays in
 * this array only because dropping a Postgres enum member requires recreating
 * the type - nothing assigns it, and the repo layer maps any legacy row to
 * 'regular' on the way out. Do not reintroduce it.
 */
export const customerCategory = pgEnum('customer_category', ['new', 'regular', 'vip'])

/**
 * The salon takes cards. 'card' covers any terminal payment - there is still
 * no online gateway, so this is a way of RECORDING what happened at the
 * counter, not of taking money through the app.
 */
export const paymentMethod = pgEnum('payment_method', ['cash', 'upi', 'card'])

/** Invoices are never deleted. A mistake is voided, which reverses its effects. */
export const invoiceStatus = pgEnum('invoice_status', ['completed', 'voided'])

/**
 * 'membership' is a plan sold at the counter. It rides on the invoice like any
 * other line so the fee lands in revenue where it belongs - it was previously
 * collected off-book, which meant a real sale never appeared in a report.
 */
export const invoiceItemType = pgEnum('invoice_item_type', [
  'service',
  'product',
  'combo',
  'membership',
])

/** 'void_reversal' puts stock back when an invoice is voided. */
export const inventoryTxnType = pgEnum('inventory_txn_type', [
  'purchase',
  'sale',
  'void_reversal',
])

export const membershipStatus = pgEnum('membership_status', [
  'active',
  'expired',
  'cancelled',
])

/**
 * The three tiers, in ascending order. Gold is the intended volume seller and
 * carries the MOST POPULAR flag; Royal is the premium tier.
 */
export const membershipTier = pgEnum('membership_tier', ['silver', 'gold', 'royal'])

/**
 * What a single redemption spent.
 *
 * 'haircut'  - one of the free basic haircuts
 * 'standard' - one "Pick Any" from the standard pool
 * 'premium'  - one "Pick Any" from the premium pool
 * 'bill_discount' - Royal's one-time Rs 300 off a Rs 749+ bill
 *
 * Every redemption is a row, never just a decremented counter, so voiding an
 * invoice can hand the exact benefit back and "the same benefit cannot be
 * selected twice" is answerable rather than inferred.
 */
export const membershipBenefitKind = pgEnum('membership_benefit_kind', [
  'haircut',
  'standard',
  'premium',
  'bill_discount',
])

export const discountRuleType = pgEnum('discount_rule_type', ['off_peak', 'seasonal'])

export const reviewSentiment = pgEnum('review_sentiment', [
  'positive',
  'neutral',
  'negative',
])

/** Positive reviews auto-send. Negative ones wait for an owner. */
export const reviewReplyStatus = pgEnum('review_reply_status', [
  'none',
  'awaiting_approval',
  'sent',
  'skipped',
])

export const whatsappMessageType = pgEnum('whatsapp_message_type', ['utility', 'marketing'])

/**
 * A campaign is dispatched off the request, so it needs a lifecycle a client
 * can poll. 'sending' is what makes real progress possible - the row carries
 * sent/failed counters that tick up while it runs.
 */
export const campaignStatus = pgEnum('campaign_status', [
  'queued',
  'sending',
  'done',
  'failed',
])

export const whatsappStatus = pgEnum('whatsapp_status', [
  'queued',
  'sent',
  'delivered',
  'read',
  'failed',
])

/**
 * Why somebody is or is not at work on a given day.
 *
 * 'leave' is kept apart from 'absent' deliberately: one is approved time off
 * and the other is a no-show, and an owner asking "how many days did Ramesh
 * miss" means the second. Collapsing them would make that unanswerable.
 */
export const attendanceStatus = pgEnum('attendance_status', [
  'present',
  'absent',
  'leave',
])

export const notificationType = pgEnum('notification_type', [
  'low_stock',
  'new_review',
  'negative_review',
])
