import { sql } from 'drizzle-orm'
import {
  pgTable, uuid, text, integer, boolean, date, jsonb, numeric, timestamp, index,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { attendanceStatus, userRole } from './enums.js'
import { timestamps, softDelete } from './_shared.js'

/**
 * The top-level tenant. Selling this product to a second salon chain is
 * one INSERT here - no new deployment, no code change.
 */
export const franchise = pgTable('franchise', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),

  /**
   * Business particulars, captured at onboarding because chasing twenty salons
   * for them a year later is worse than asking once.
   *
   * GSTIN is OPTIONAL. Plenty of small salons are below the registration
   * threshold, and refusing to onboard one because it has no GSTIN would be
   * inventing a requirement. It is here so that a compliant tax invoice - which
   * the schema was built to allow later, see the gstRate note on service -
   * has the seller's number available when that day comes.
   */
  gstin: text('gstin'),
  address: text('address'),
  phone: text('phone'),

  /**
   * Set to stop a franchise using the platform without destroying anything.
   *
   * The lever for non-payment. `authenticate` refuses every user of a suspended
   * franchise, so access stops at the next request, and lifting it restores
   * everyone exactly as they were. Deliberately NOT a delete: the salon's
   * invoices, customers and stock are their records, and a billing dispute is
   * not a reason to destroy them.
   */
  suspendedAt: timestamp('suspended_at', { withTimezone: true }),
  suspendedReason: text('suspended_reason'),

  ...timestamps,
  ...softDelete,
})

/**
 * VYLAURA'S OWN STAFF. Not a salon's.
 *
 * A SEPARATE TABLE FROM `app_user`, AND THAT IS THE POINT.
 *
 * Every `app_user` row belongs to a franchise, and every query in this codebase
 * is scoped by that franchise id - which is the one guarantee the whole test
 * suite is built around. A platform administrator has no franchise, so putting
 * them in `app_user` would mean a nullable franchise id and an exception inside
 * every scoped query. One forgotten exception is a cross-tenant leak.
 *
 * Keeping them apart means `app_user` continues to mean exactly "somebody who
 * works at a salon", and a platform admin cannot appear in a franchise-scoped
 * result by accident, because they are not in that table at all.
 *
 * WHAT THIS ROLE CAN AND CANNOT DO. It provisions: create a franchise, appoint
 * its first Super Owner, suspend for non-payment, and read COUNTS. It cannot
 * read any salon's customers, invoices or revenue, and there is no route that
 * lets it act as a salon. That line is deliberate and it is also what keeps the
 * Data Processing Addendum honest - Vylaura promises clients it processes their
 * data only on their instructions, and a support account that can browse any
 * customer list would make that untrue.
 *
 * The first row is created by hand. An API that can mint the first platform
 * admin is a backdoor, however well intentioned.
 */
export const platformAdmin = pgTable('platform_admin', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The Google address they sign in with. This IS the grant. */
  email: text('email').notNull(),
  name: text('name').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  /** Bound on first sign-in, then verified, exactly as for a salon user. */
  supabaseUid: uuid('supabase_uid'),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  ...timestamps,
}, (t) => [
  uniqueIndex('platform_admin_email_uq').on(t.email),
])

/**
 * The included marketing allowance, per branch per calendar month.
 *
 * Lives here rather than inside the WhatsApp service because two places now
 * need the same number: the send path, which refuses a campaign that would
 * exceed it, and the platform admin surface, which shows and raises it. Two
 * copies would drift, and the drift would be invisible until a salon was
 * refused a send its quota screen said it could make.
 *
 * ONLY A PLATFORM ADMINISTRATOR MAY RAISE THIS. It was once editable in the
 * settings a salon changes itself, which let the party paying the overage lift
 * their own ceiling. See modules/platform/platform.routes.ts.
 */
export const DEFAULT_MONTHLY_MARKETING_CAP = 300

/** Typed shape for branch.settings. Validate with Zod before writing. */
export type BranchSettings = {
  monthlyRevenueGoal: number          // 600000
  lowStockThresholdDefault: number    // 5
  /**
   * Marketing messages allowed per CALENDAR MONTH, in salon time. A daily cap
   * throttled the wrong thing: campaigns are run occasionally to a large
   * audience, not drip-fed, so a per-day ceiling refused a normal send while
   * doing nothing about monthly spend.
   */
  whatsappMonthlyMarketingCap: number // 300
  operatingHours: { open: string; close: string }  // "06:00" / "22:00"
  /**
   * Salon logo, drawn on the invoice PDF and used by the frontend for
   * on-screen branding. The bill is the one artefact a customer keeps, and it
   * carries the client's brand, not ours.
   */
  logoUrl?: string
  /**
   * Whether an AI reply to a 4- or 5-star Google review is posted the moment
   * it is drafted, or waits for an owner like every 1-3 star reply does.
   *
   * ABSENT MEANS ON, so every branch that existed before this switch keeps
   * the behaviour it had. Replies to 1-3 star reviews always wait for an owner
   * whatever this says. It is the salon's name on every public reply, so the
   * salon decides.
   */
  reviewAutoReply?: boolean
}

export const branch = pgTable('branch', {
  id: uuid('id').primaryKey().defaultRandom(),
  franchiseId: uuid('franchise_id').notNull().references(() => franchise.id),
  /** Invoice-number prefix, e.g. "MUM01". Unique within the franchise. */
  code: text('code').notNull(),
  name: text('name').notNull(),
  address: text('address'),
  phone: text('phone'),
  googleReviewUrl: text('google_review_url'),
  /**
   * THIS BRANCH'S OWN Google Business Profile connection.
   *
   * Each salon authorises Vylaura under its own Google account, so the refresh
   * token belongs to the branch rather than to the platform. That is the whole
   * point: the previous model needed Vylaura's own account added as a manager on
   * every profile, which does not scale and gives one credential authority over
   * every client's listing.
   *
   * The token is ENCRYPTED (lib/crypto.ts). It grants management access to a
   * client's public listing, and disk encryption alone would leave it readable
   * to anyone with a backup file or a stray SELECT.
   */
  googleRefreshToken: text('google_refresh_token'),
  googleConnectedAt: timestamp('google_connected_at', { withTimezone: true }),
  /** The Google account that authorised, shown so an owner can see whose it is. */
  googleAccountEmail: text('google_account_email'),
  /**
   * Set when Google refuses the stored token - revoked access, a password
   * change, or an expired testing-mode grant. Polling stops for this branch and
   * the dashboard asks them to reconnect, rather than retrying forever while the
   * feature silently does nothing.
   */
  googleConnectionError: text('google_connection_error'),
  /** Google Business Profile location id, used by the reviews poller. */
  googleLocationId: text('google_location_id'),
  /**
   * Replaces the branch_settings key/value table from the original plan.
   * A key/value table would make monthlyRevenueGoal a *string* you re-parse
   * in a dozen places; this stays typed end to end.
   */
  settings: jsonb('settings').$type<BranchSettings>().notNull().default(sql`'{}'::jsonb`),
  /** Backing counter for next_invoice_number(). Never write to this directly. */
  invoiceCounter: integer('invoice_counter').notNull().default(0),
  ...timestamps,
  ...softDelete,
}, (t) => [
  uniqueIndex('branch_franchise_code_uq').on(t.franchiseId, t.code),
  index('branch_franchise_idx').on(t.franchiseId),
])

/**
 * An auth identity - only people who actually log in get a row here.
 * Named app_user because `user` is a reserved word in Postgres and would
 * need quoting in every single query.
 */
export const appUser = pgTable('app_user', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Supabase auth.users.id. Null until their first successful sign-in. */
  supabaseUid: uuid('supabase_uid'),
  /**
   * Set when this row was deactivated as part of ARCHIVING ITS BRANCH.
   *
   * Restoring the branch reactivates only the rows carrying this marker.
   * Without it, restore would also reinstate anyone who had been revoked
   * deliberately before the archive - handing access back to a person somebody
   * had taken it away from, silently, as a side effect of an unrelated action.
   */
  archivedWithBranchAt: timestamp('archived_with_branch_at', { withTimezone: true }),

  franchiseId: uuid('franchise_id').notNull().references(() => franchise.id),
  /** NULL for super_owner, who is scoped to the whole franchise. */
  branchId: uuid('branch_id').references(() => branch.id),
  role: userRole('role').notNull(),
  name: text('name').notNull(),
  /**
   * The invite gate. Google sign-in succeeds for anyone; the backend then
   * looks up this email and returns 403 if there's no row.
   */
  email: text('email').notNull(),
  phone: text('phone'),
  isActive: boolean('is_active').notNull().default(true),
  ...timestamps,
  ...softDelete,
}, (t) => [
  uniqueIndex('app_user_email_uq').on(t.email),
  uniqueIndex('app_user_supabase_uid_uq').on(t.supabaseUid),
  index('app_user_franchise_idx').on(t.franchiseId),
  index('app_user_branch_idx').on(t.branchId),
])

/**
 * Someone who performs services. Every barber gets a row here whether or not
 * they ever log in - the leaderboard, commission, and "who attended this
 * customer" all read from THIS table, never from app_user.
 *
 * A receptionist who also cuts hair has a row in both, linked by userId.
 */
export const staff = pgTable('staff', {
  id: uuid('id').primaryKey().defaultRandom(),
  franchiseId: uuid('franchise_id').notNull().references(() => franchise.id),
  branchId: uuid('branch_id').notNull().references(() => branch.id),
  /** Set only if this person also has a login. */
  userId: uuid('user_id').references(() => appUser.id),
  name: text('name').notNull(),
  phone: text('phone'),
  /** 5.00 = 5%. Per-person so it can vary later without a migration. */
  commissionRate: numeric('commission_rate', { precision: 5, scale: 2 })
    .notNull().default('5.00'),
  isActive: boolean('is_active').notNull().default(true),
  /**
   * Set when this row was deactivated as part of ARCHIVING ITS BRANCH.
   *
   * Restoring the branch reactivates only the rows carrying this marker.
   * Without it, restore would also reinstate anyone who had been revoked
   * deliberately before the archive - handing access back to a person somebody
   * had taken it away from, silently, as a side effect of an unrelated action.
   */
  archivedWithBranchAt: timestamp('archived_with_branch_at', { withTimezone: true }),
  ...timestamps,
  ...softDelete,
}, (t) => [
  index('staff_branch_idx').on(t.branchId),
  uniqueIndex('staff_user_uq').on(t.userId),
])

/**
 * When somebody came in and when they left, one row per person per day.
 *
 * `workDate` IS THE SALON-LOCAL CALENDAR DAY, stored separately rather than
 * derived from checkInAt. Deriving it would mean every read re-deriving the
 * IST day from a UTC instant, and a staff member marked absent has no instant
 * to derive from at all - the row still has to belong to a day.
 *
 * The times are full instants, not `time` columns, so hours worked subtract
 * correctly and a late close that runs past midnight is still one shift on the
 * day it started rather than two half-days.
 *
 * NOT soft-deleted. An attendance sheet is a record of what happened; a
 * correction overwrites the row, and the unique index below is what makes
 * marking somebody twice impossible rather than merely unlikely.
 */
export const staffAttendance = pgTable('staff_attendance', {
  id: uuid('id').primaryKey().defaultRandom(),
  franchiseId: uuid('franchise_id').notNull().references(() => franchise.id),
  branchId: uuid('branch_id').notNull().references(() => branch.id),
  staffId: uuid('staff_id').notNull().references(() => staff.id),

  /** YYYY-MM-DD in salon time. The day this shift belongs to. */
  workDate: date('work_date').notNull(),
  status: attendanceStatus('status').notNull().default('present'),

  /** Both null on an absent or leave day, and null while a shift is open. */
  checkInAt: timestamp('check_in_at', { withTimezone: true }),
  checkOutAt: timestamp('check_out_at', { withTimezone: true }),

  /** "Half day", "came late - traffic". Free text, for the owner's own use. */
  notes: text('notes'),

  /** Who marked it. An attendance sheet is only as good as its provenance. */
  recordedBy: uuid('recorded_by').references(() => appUser.id),

  ...timestamps,
}, (t) => [
  // One row per person per day. A second mark is an EDIT of the first.
  uniqueIndex('staff_attendance_uq').on(t.staffId, t.workDate),
  index('staff_attendance_branch_date_idx').on(t.branchId, t.workDate),
])
