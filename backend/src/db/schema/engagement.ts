import { sql } from 'drizzle-orm'
import {
  pgTable, uuid, text, integer, boolean, numeric, jsonb, timestamp, index,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import {
  campaignStatus, reviewSentiment, reviewReplyStatus, whatsappMessageType,
  whatsappStatus, notificationType,
} from './enums.js'
import { branch, appUser, franchise } from './core.js'
import { customer } from './customer.js'
import { invoice } from './billing.js'
import { timestamps } from './_shared.js'

export const review = pgTable('review', {
  id: uuid('id').primaryKey().defaultRandom(),
  branchId: uuid('branch_id').notNull().references(() => branch.id),
  /** Google's own review id. Unique so the poller is idempotent. */
  externalId: text('external_id').notNull(),
  authorName: text('author_name'),
  rating: integer('rating').notNull(),
  text: text('text'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  sentiment: reviewSentiment('sentiment'),
  aiReply: text('ai_reply'),
  /**
   * 4-5 stars: generated and sent automatically.
   * 1-3 stars: parked at awaiting_approval until an owner approves or edits.
   */
  replyStatus: reviewReplyStatus('reply_status').notNull().default('none'),
  repliedAt: timestamp('replied_at', { withTimezone: true }),
  approvedBy: uuid('approved_by').references(() => appUser.id),
  ...timestamps,
}, (t) => [
  uniqueIndex('review_external_uq').on(t.externalId),
  index('review_branch_posted_idx').on(t.branchId, t.postedAt),
  index('review_pending_idx').on(t.branchId, t.replyStatus),
])

/**
 * Exactly two use cases, no more:
 *   utility   - bill + Google review link, automatic after billing (~Rs 0.115)
 *   marketing - promotional campaign, sent manually by an owner (~Rs 0.86)
 *
 * Partition by month once volume justifies it; not needed at one branch.
 */
export const whatsappMessage = pgTable('whatsapp_message', {
  id: uuid('id').primaryKey().defaultRandom(),
  branchId: uuid('branch_id').notNull().references(() => branch.id),
  customerId: uuid('customer_id').references(() => customer.id),
  /** Set for post-billing messages so delivery can be traced back to a bill. */
  invoiceId: uuid('invoice_id').references(() => invoice.id),
  /** 10 digits as stored; 91 is prepended when calling the Meta API. */
  phone: text('phone').notNull(),
  messageType: whatsappMessageType('message_type').notNull(),
  templateName: text('template_name'),
  body: text('body'),
  status: whatsappStatus('status').notNull().default('queued'),
  /** Meta's message id, for matching delivery webhooks. */
  externalId: text('external_id'),
  errorMessage: text('error_message'),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  ...timestamps,
}, (t) => [
  index('wa_branch_created_idx').on(t.branchId, t.createdAt),
  index('wa_external_idx').on(t.externalId),
  index('wa_customer_idx').on(t.customerId),
])

/**
 * One promotional campaign, dispatched by a background job.
 *
 * The send loop used to run inside the request. At the default cap of 50 that
 * was fine, but the cap accepts up to 10,000 - and a request performing
 * thousands of sequential Meta calls outlives any proxy timeout. The owner then
 * sees a failure and presses send again.
 *
 * Now: the endpoint records intent and returns 202, a job does the work, and
 * the counters below tick up so the client can show real progress.
 */
export const whatsappCampaign = pgTable('whatsapp_campaign', {
  id: uuid('id').primaryKey().defaultRandom(),
  franchiseId: uuid('franchise_id').notNull().references(() => franchise.id),
  branchId: uuid('branch_id').notNull().references(() => branch.id),
  createdBy: uuid('created_by').notNull().references(() => appUser.id),

  message: text('message').notNull(),
  templateName: text('template_name').notNull(),
  /** The segment filter, so the audience is re-resolved by the worker. */
  audience: jsonb('audience')
    .$type<{
      category?: string
      isActive?: boolean
      customerIds?: string[]
      /** Members whose plan lapsed within the last week and were not yet chased. */
      recentlyLapsed?: boolean
    }>()
    .notNull()
    .default(sql`'{}'::jsonb`),

  status: campaignStatus('status').notNull().default('queued'),
  total: integer('total').notNull().default(0),
  sent: integer('sent').notNull().default(0),
  failed: integer('failed').notNull().default(0),
  /** Kept for reporting. Deliberately not shown on the campaign screen. */
  estimatedCost: numeric('estimated_cost', { precision: 10, scale: 2 }).notNull().default('0'),
  error: text('error'),

  /** Replay protection, same contract as billing. */
  idempotencyKey: text('idempotency_key'),

  startedAt: timestamp('started_at', { withTimezone: true }),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  ...timestamps,
}, (t) => [
  uniqueIndex('campaign_idempotency_uq').on(t.branchId, t.idempotencyKey),
  index('campaign_branch_created_idx').on(t.branchId, t.createdAt),
])

export const notification = pgTable('notification', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => appUser.id),
  branchId: uuid('branch_id').references(() => branch.id),
  type: notificationType('type').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  isRead: boolean('is_read').notNull().default(false),
  ...timestamps,
}, (t) => [
  index('notification_user_idx').on(t.userId, t.isRead, t.createdAt),
])
