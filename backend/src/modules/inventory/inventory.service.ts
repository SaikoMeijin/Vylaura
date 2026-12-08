import type { Ctx } from '../../lib/context.js'
import { resolveBranchScope } from '../../lib/context.js'
import { businessRule, notFound } from '../../lib/errors.js'
import { monthRange } from '../../lib/period.js'
import * as repo from './inventory.repo.js'
import { QUEUE, enqueue } from '../../jobs/index.js'
import type { ListProductsQuery, SalesReportQuery } from './inventory.schema.js'

function branchOrFail(ctx: Ctx, requested?: string) {
  const branchId = resolveBranchScope(ctx, requested)
  if (!branchId) throw businessRule('Choose a branch - stock is tracked per branch.')
  return branchId
}

export async function listProducts(ctx: Ctx, query: ListProductsQuery) {
  const branchId = branchOrFail(ctx, query.branchId)
  return repo.listWithStock(ctx, branchId, query)
}

/**
 * Products a receptionist may put on a bill.
 *
 * "Services + products on one bill" is the first line of Module 1, and the
 * receptionist is the person who rings up bills - but the rest of /inventory is
 * Owner+, so until this existed they could sell a haircut and not the wax they
 * had just used.
 *
 * Deliberately narrow: id, name, price and stock. No cost price, no margin, no
 * transaction history. Opening the full product route would have been fewer
 * lines and would have leaked what every item cost the salon.
 */
export async function listSellable(ctx: Ctx, branchIdParam?: string) {
  const branchId = branchOrFail(ctx, branchIdParam)
  const rows = await repo.listWithStock(ctx, branchId, {})
  return rows
    .filter((p) => p.isActive)
    .map((p) => ({
      id: p.id,
      name: p.name,
      brand: p.brand,
      sellingPrice: p.sellingPrice,
      currentStock: p.currentStock,
    }))
}

export async function createProduct(ctx: Ctx, input: Record<string, unknown>) {
  return repo.createProduct(ctx, input)
}

export async function updateProduct(ctx: Ctx, id: string, patch: Record<string, unknown>) {
  const row = await repo.updateProduct(ctx, id, patch)
  if (!row) throw notFound('Product')
  return row
}

export async function deleteProduct(ctx: Ctx, id: string) {
  const row = await repo.softDeleteProduct(ctx, id)
  if (!row) throw notFound('Product')
  return { id: row.id }
}

/** Stock IN. Sales go OUT through billing, never through here. */
export async function recordPurchase(ctx: Ctx, input: {
  productId: string; quantity: number; unitCost?: string | null
  notes?: string | null; branchId?: string
}) {
  const branchId = branchOrFail(ctx, input.branchId)
  if (!(await repo.findProduct(ctx, input.productId))) throw notFound('Product')

  const item = await repo.recordPurchase(ctx, { ...input, branchId })
  await enqueue(QUEUE.LOW_STOCK_ALERT, { branchId })
  return { productId: input.productId, currentStock: item.currentStock }
}

export async function setMinStockLevel(ctx: Ctx, input: {
  productId: string; minStockLevel: number; branchId?: string
}) {
  const branchId = branchOrFail(ctx, input.branchId)
  if (!(await repo.findProduct(ctx, input.productId))) throw notFound('Product')

  const item = await repo.setMinStockLevel(branchId, input.productId, input.minStockLevel)
  return { productId: input.productId, minStockLevel: item.minStockLevel }
}

export async function transactions(ctx: Ctx, branchIdParam?: string, productId?: string) {
  const branchId = branchOrFail(ctx, branchIdParam)
  return repo.transactions(ctx, branchId, productId)
}

/**
 * Most sold, then least sold, then never sold - ordered exactly as the spec
 * asks. Products with zero sales stay in the result with unitsSold 0 rather
 * than disappearing, which is the entire point of the report.
 */
export async function salesReport(ctx: Ctx, query: SalesReportQuery) {
  const branchId = branchOrFail(ctx, query.branchId)
  // Salon-local month, matching the dashboard and the reports.
  const { from, to } = monthRange(query.year, query.month)

  const rows = await repo.salesReport(ctx, branchId, from, to)
  return {
    period: { year: query.year, month: query.month },
    sold: rows.filter((r) => r.unitsSold > 0),
    neverSold: rows.filter((r) => r.unitsSold === 0),
  }
}

export async function summary(ctx: Ctx, branchIdParam?: string) {
  const branchId = branchOrFail(ctx, branchIdParam)
  const [lowStock, value] = await Promise.all([
    repo.lowStockCount(ctx, branchId),
    repo.stockValue(ctx, branchId),
  ])
  return { lowStockCount: lowStock, stockValueAtCost: value }
}
