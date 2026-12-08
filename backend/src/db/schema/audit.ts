import {
  pgTable, uuid, text, jsonb, timestamp, index,
} from 'drizzle-orm/pg-core'
import { franchise, branch, appUser } from './core.js'

/**
 * WHO DID WHAT, AND WHEN.
 *
 * Until this existed there was no way to answer the questions that get asked
 * after something goes wrong: who voided that bill, who changed that price,
 * who gave somebody Owner access, who cancelled a customer's membership. The
 * rows themselves record the outcome; nothing recorded the decision.
 *
 * APPEND ONLY. Nothing in the application updates or deletes a row here, and
 * nothing should - an audit trail an operator can quietly edit is not one.
 * Voiding an invoice writes a second entry rather than amending the first.
 *
 * WHAT MUST NEVER GO IN `details`: passwords, tokens, card numbers, or a
 * customer's full contact details. It is a record of an ACTION, not a copy of
 * the data the action touched, and it inherits the same retention rules as
 * everything else - see docs/security.md.
 */
export const auditLog = pgTable('audit_log', {
  id: uuid('id').primaryKey().defaultRandom(),

  /** Tenant scoping, exactly as everywhere else. */
  franchiseId: uuid('franchise_id').notNull().references(() => franchise.id),
  /** Null for a franchise-wide action such as creating a branch. */
  branchId: uuid('branch_id').references(() => branch.id),

  /**
   * Who acted. Nullable ONLY so a background job can record itself; every
   * request-driven entry carries a real user.
   */
  actorId: uuid('actor_id').references(() => appUser.id),
  /** Copied at the time, so a later rename or revocation still resolves. */
  actorEmail: text('actor_email'),
  actorRole: text('actor_role'),

  /** e.g. "invoice.void", "user.role_changed", "membership.cancel". */
  action: text('action').notNull(),
  /** The table or domain the action touched, e.g. "invoice". */
  entity: text('entity').notNull(),
  entityId: uuid('entity_id'),

  /**
   * What changed, in the smallest form that answers the question later.
   * Deliberately loose, deliberately small.
   */
  details: jsonb('details').$type<Record<string, unknown>>(),

  /**
   * Where the request came from. Useful for an incident, and it is personal
   * data - so it inherits the retention policy rather than being kept forever.
   */
  ip: text('ip'),

  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('audit_franchise_created_idx').on(t.franchiseId, t.createdAt),
  index('audit_entity_idx').on(t.entity, t.entityId),
  index('audit_actor_idx').on(t.actorId, t.createdAt),
  index('audit_action_idx').on(t.franchiseId, t.action, t.createdAt),
])
