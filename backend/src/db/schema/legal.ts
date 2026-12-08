import {
  pgTable, uuid, text, timestamp, index,
} from 'drizzle-orm/pg-core'
import { franchise, appUser } from './core.js'

/**
 * THE VERSIONS IN FORCE. One place, and this is it.
 *
 * THE SERVER DECIDES WHAT IS BEING ACCEPTED, NEVER THE CLIENT. A request that
 * could name the version it was accepting could claim to have accepted a
 * version nobody was ever shown, which is exactly the claim this table exists
 * to answer.
 *
 * Raising either number re-asks every salon, so it is a deliberate act. These
 * must match the version line printed in the published documents - which live
 * in the FRONTEND repository at src/content/legal/*.md, with their own
 * build-time guard. Bump both together, in the same change, or the record will
 * name a version the reader never saw.
 */
export const LEGAL_VERSIONS = {
  terms: '2',
  privacy: '2',
} as const

/**
 * WHO ACCEPTED THE TERMS, ON BEHALF OF WHICH BUSINESS, AND WHEN.
 *
 * The "by continuing you agree" line on the login page is a statement. This is
 * the evidence. Without it, a salon disputing a clause in a year's time gets no
 * answer at all.
 *
 * ACCEPTANCE IS PER BUSINESS, NOT PER PERSON. The Terms bind the salon, so only
 * a Super Owner is asked and their acceptance covers the whole franchise. A
 * second Super Owner appointed later inherits it rather than being asked again,
 * and nobody else is ever asked at all: a receptionist with a customer at the
 * counter must not meet a legal screen. Blocking them would buy no evidence -
 * they cannot bind the business - and would cost a real queue in a real salon.
 *
 * APPEND ONLY. Nothing updates or deletes a row here. A new version writes a
 * NEW row and the superseded acceptance survives beside it, because the
 * question later is "what did they agree to at the time", and a record that can
 * be overwritten proves nothing.
 *
 * THE NAME AND EMAIL ARE COPIED, NOT JOINED. `app_user.email` is the
 * credential and is deliberately editable - PATCH /users/:id can move access to
 * a different Google account - so resolving the accepter through a join at read
 * time would silently rewrite who accepted. What is stored is who it was on the
 * day.
 */
export const termsAcceptance = pgTable('terms_acceptance', {
  id: uuid('id').primaryKey().defaultRandom(),

  /** The business bound by this acceptance. */
  franchiseId: uuid('franchise_id').notNull().references(() => franchise.id),

  /**
   * The Super Owner who accepted. Kept for the link back to a live account,
   * but never relied on for WHO accepted - see the copied fields below.
   */
  acceptedById: uuid('accepted_by_id').notNull().references(() => appUser.id),
  /** Frozen at the time of acceptance. Do not join to app_user to display these. */
  acceptedByEmail: text('accepted_by_email').notNull(),
  acceptedByName: text('accepted_by_name').notNull(),

  /** Decided by the server from LEGAL_VERSIONS above, never sent by the client. */
  termsVersion: text('terms_version').notNull(),
  privacyVersion: text('privacy_version').notNull(),

  acceptedAt: timestamp('accepted_at', { withTimezone: true }).notNull().defaultNow(),

  /**
   * Where from. Weak evidence on its own and deliberately nullable - behind a
   * proxy the address may be absent or wrong - but it is the difference between
   * "somebody clicked" and "this was accepted from the salon's own premises on
   * a Tuesday morning".
   */
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
}, (t) => [
  /** The only read that matters: has THIS franchise accepted, and what. */
  index('terms_acceptance_franchise_idx').on(t.franchiseId, t.acceptedAt),
])
