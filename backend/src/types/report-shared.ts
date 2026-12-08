/**
 * Small shared shapes the reports lean on.
 *
 * Kept out of the Drizzle schema so a report can name a tier without importing
 * a table definition and dragging the database client along with it.
 */
export type MembershipTier = 'silver' | 'gold' | 'royal'
