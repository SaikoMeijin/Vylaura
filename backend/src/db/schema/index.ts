/**
 * 20 tables. Changes from the original 20-table plan:
 *
 *   + staff          barbers exist whether or not they have a login
 *   + discount_rule  off-peak and seasonal offers need a table, not a setting
 *   - customer_visit every field was derivable from invoice; duplicated state drifts
 *   - branch_settings folded into branch.settings (typed jsonb)
 *   ~ user           renamed app_user ("user" is a reserved word in Postgres)
 */
export * from './enums.js'
export * from './core.js'
export * from './customer.js'
export * from './catalog.js'
export * from './inventory.js'
export * from './billing.js'
export * from './membership.js'
export * from './engagement.js'
export * from './audit.js'
export * from './legal.js'
