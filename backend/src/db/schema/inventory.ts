import {
  pgTable, uuid, text, integer, boolean, numeric, index, uniqueIndex,
} from 'drizzle-orm/pg-core'
import { inventoryTxnType } from './enums.js'
import { franchise, branch, appUser } from './core.js'
import { timestamps, softDelete } from './_shared.js'

/** Catalogue entry. Franchise-wide - stock levels are per branch. */
export const product = pgTable('product', {
  id: uuid('id').primaryKey().defaultRandom(),
  franchiseId: uuid('franchise_id').notNull().references(() => franchise.id),
  name: text('name').notNull(),
  brand: text('brand'),
  category: text('category'),
  sku: text('sku'),
  costPrice: numeric('cost_price', { precision: 10, scale: 2 }).notNull(),
  /** GST-inclusive, like services. */
  sellingPrice: numeric('selling_price', { precision: 10, scale: 2 }).notNull(),
  mrp: numeric('mrp', { precision: 10, scale: 2 }),
  /** Retail products are often 18%, some categories 28%. Not shown in v1. */
  gstRate: numeric('gst_rate', { precision: 5, scale: 2 }).notNull().default('18.00'),
  isActive: boolean('is_active').notNull().default(true),
  ...timestamps,
  ...softDelete,
}, (t) => [
  uniqueIndex('product_franchise_sku_uq').on(t.franchiseId, t.sku),
  index('product_franchise_idx').on(t.franchiseId),
])

/** Stock level for one product at one branch. No transfers between branches. */
export const inventoryItem = pgTable('inventory_item', {
  id: uuid('id').primaryKey().defaultRandom(),
  branchId: uuid('branch_id').notNull().references(() => branch.id),
  productId: uuid('product_id').notNull().references(() => product.id),
  currentStock: integer('current_stock').notNull().default(0),
  minStockLevel: integer('min_stock_level').notNull().default(5),
  ...timestamps,
}, (t) => [
  uniqueIndex('inventory_item_uq').on(t.branchId, t.productId),
  index('inventory_item_branch_idx').on(t.branchId),
])

/**
 * Append-only ledger. currentStock is derived from these but kept as a
 * counter for fast reads - both are written in the same transaction.
 * A 'sale' row is created by billing; 'void_reversal' puts it back.
 */
export const inventoryTransaction = pgTable('inventory_transaction', {
  id: uuid('id').primaryKey().defaultRandom(),
  inventoryItemId: uuid('inventory_item_id').notNull().references(() => inventoryItem.id),
  type: inventoryTxnType('type').notNull(),
  /** Always positive. The type decides the direction. */
  quantity: integer('quantity').notNull(),
  /** invoice.id for sale/void_reversal; a purchase reference otherwise. */
  referenceId: uuid('reference_id'),
  unitCost: numeric('unit_cost', { precision: 10, scale: 2 }),
  performedBy: uuid('performed_by').references(() => appUser.id),
  notes: text('notes'),
  ...timestamps,
}, (t) => [
  index('inv_txn_item_idx').on(t.inventoryItemId, t.createdAt),
  index('inv_txn_reference_idx').on(t.referenceId),
])
