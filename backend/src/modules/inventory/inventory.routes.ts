import { Router } from 'express'
import { requireCtx } from '../../lib/context.js'
import { created, ok } from '../../lib/respond.js'
import { validate } from '../../middleware/validate.js'
import { requireOwner, requireRole } from '../../middleware/rbac.js'
import * as inventory from './inventory.service.js'
import { audit } from '../../lib/audit.js'
import {
  createProductSchema, listProductsSchema, minStockSchema, purchaseSchema,
  salesReportSchema, updateProductSchema,
  type ListProductsQuery, type SalesReportQuery,
} from './inventory.schema.js'

export const inventoryRoutes = Router()

/**
 * The ONE inventory route open to whoever is billing - the product picker on
 * the billing screen. Declared before the Owner+ gate below, so ordering is
 * what keeps it reachable; do not move it.
 *
 * Mirrors /staff/active: slim, read-only, and free of anything commercially
 * sensitive.
 */
inventoryRoutes.get(
  '/sellable',
  requireRole('super_owner', 'owner', 'receptionist', 'staff'),
  async (req, res) => {
    const branchId = (req.query as { branchId?: string }).branchId
    ok(res, await inventory.listSellable(requireCtx(req), branchId))
  },
)

/** Everything below is Owner+ - cost prices, purchases, and the ledger. */
inventoryRoutes.use(requireOwner)

inventoryRoutes.get('/products', validate(listProductsSchema, 'query'), async (req, res) => {
  ok(res, await inventory.listProducts(requireCtx(req), req.query as unknown as ListProductsQuery))
})

/*
 * A product is a price and a stock line. The actions existed in AuditAction
 * from the start but nothing ever wrote them.
 */
inventoryRoutes.post('/products', validate(createProductSchema), async (req, res) => {
  const row = await inventory.createProduct(requireCtx(req), req.body)
  audit(req, {
    action: 'product.created',
    entity: 'product',
    entityId: row.id,
    details: { name: row.name, sellingPrice: row.sellingPrice },
  })
  created(res, row)
})

inventoryRoutes.patch('/products/:id', validate(updateProductSchema), async (req, res) => {
  const row = await inventory.updateProduct(requireCtx(req), String(req.params.id), req.body)
  audit(req, {
    action: 'product.updated',
    entity: 'product',
    entityId: row.id,
    details: { fields: Object.keys(req.body as object), sellingPrice: row.sellingPrice },
  })
  ok(res, row)
})

inventoryRoutes.delete('/products/:id', async (req, res) => {
  const row = await inventory.deleteProduct(requireCtx(req), String(req.params.id))
  audit(req, { action: 'product.deleted', entity: 'product', entityId: row.id })
  ok(res, row)
})

/** Stock IN. Stock out happens through billing, never here. */
inventoryRoutes.post('/purchases', validate(purchaseSchema), async (req, res) => {
  const result = await inventory.recordPurchase(requireCtx(req), req.body)
  // Stock in is the only way inventory rises without a void; an adjustment
  // nobody can trace is how shrinkage hides.
  audit(req, {
    action: 'inventory.purchase',
    entity: 'product',
    entityId: result.productId,
    details: { quantity: req.body.quantity, currentStock: result.currentStock },
  })
  created(res, result)
})

inventoryRoutes.post('/min-stock', validate(minStockSchema), async (req, res) => {
  const result = await inventory.setMinStockLevel(requireCtx(req), req.body)
  audit(req, {
    action: 'inventory.min_stock',
    entity: 'product',
    entityId: result.productId,
    details: { minStockLevel: result.minStockLevel },
  })
  ok(res, result)
})

inventoryRoutes.get('/transactions', async (req, res) => {
  const q = req.query as { branchId?: string; productId?: string }
  ok(res, await inventory.transactions(requireCtx(req), q.branchId, q.productId))
})

/** Most sold, least sold, then never sold. */
inventoryRoutes.get('/report', validate(salesReportSchema, 'query'), async (req, res) => {
  ok(res, await inventory.salesReport(requireCtx(req), req.query as unknown as SalesReportQuery))
})

inventoryRoutes.get('/summary', async (req, res) => {
  ok(res, await inventory.summary(requireCtx(req), (req.query as { branchId?: string }).branchId))
})
