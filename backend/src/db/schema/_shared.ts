import { timestamp } from 'drizzle-orm/pg-core'

/** Every table carries these. */
export const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}

/**
 * Soft delete for business-critical rows. Nothing here is ever hard-deleted -
 * a deleted service still has to resolve on last year's invoices.
 * Every repo query must filter `isNull(table.deletedAt)`.
 */
export const softDelete = {
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}
