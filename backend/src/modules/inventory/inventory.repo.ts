import { and, asc, desc, eq, gte, ilike, isNull, lt, lte, or, sql } from 'drizzle-orm'
import { db } from '../../db/client.js'
import {
  inventoryItem, inventoryTransaction, invoice, invoiceItem, product,
} from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import { parsePriceSearch } from '../../lib/price-search.js'

const scope = (ctx: Ctx) =>
  and(eq(product.franchiseId, ctx.franchiseId), isNull(product.deletedAt))

/**
 * Products are franchise-wide; STOCK is per branch. A left join means a product
 * with no inventory row at this branch still appears, showing zero - otherwise
 * a newly added product would be invisible until someone recorded a purchase.
 */
export async function listWithStock(ctx: Ctx, branchId: string, filters: {
  search?: string
  lowStockOnly?: boolean
  includeInactive?: boolean
}) {
  const term = filters.search?.trim()

  return db
    .select({
      id: product.id,
      name: product.name,
      brand: product.brand,
      category: product.category,
      sku: product.sku,
      costPrice: product.costPrice,
      sellingPrice: product.sellingPrice,
      mrp: product.mrp,
      isActive: product.isActive,
      inventoryItemId: inventoryItem.id,
      currentStock: sql<number>`coalesce(${inventoryItem.currentStock}, 0)::int`,
      minStockLevel: sql<number>`coalesce(${inventoryItem.minStockLevel}, 0)::int`,
      /**
       * A product with no inventory row at this branch is not tracked here, so
       * it is not "low" - it is absent. Previously this coalesced both sides to
       * 0 and reported true, while the lowStockOnly filter below dropped the
       * same row on a NULL comparison. The two now agree.
       */
      isLow: sql<boolean>`${inventoryItem.id} is not null and ${inventoryItem.currentStock} <= ${inventoryItem.minStockLevel}`,
    })
    .from(product)
    .leftJoin(
      inventoryItem,
      and(eq(inventoryItem.productId, product.id), eq(inventoryItem.branchId, branchId)),
    )
    .where(and(
      scope(ctx),
      filters.includeInactive ? undefined : eq(product.isActive, true),
      // Name OR price, exactly as the service and combo lists do it - the
      // billing screen searches all three at once and they must agree.
      term
        ? (() => {
            const price = parsePriceSearch(term)
            const byName = ilike(product.name, `%${term}%`)
            if (!price) return byName
            return or(
              byName,
              price.kind === 'rounded'
                ? sql`round(${product.sellingPrice}) = ${price.value}`
                : sql`${product.sellingPrice} = ${price.value}::numeric`,
            )
          })()
        : undefined,
      filters.lowStockOnly
        ? lte(inventoryItem.currentStock, inventoryItem.minStockLevel)
        : undefined,
    ))
    .orderBy(asc(product.name))
}

export async function findProduct(ctx: Ctx, id: string) {
  const rows = await db.select().from(product)
    .where(and(scope(ctx), eq(product.id, id))).limit(1)
  return rows[0] ?? null
}

export async function createProduct(ctx: Ctx, input: Record<string, unknown>) {
  const [row] = await db.insert(product)
    .values({ ...input, franchiseId: ctx.franchiseId } as typeof product.$inferInsert)
    .returning()
  return row!
}

export async function updateProduct(ctx: Ctx, id: string, patch: Record<string, unknown>) {
  const [row] = await db.update(product)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(scope(ctx), eq(product.id, id)))
    .returning()
  return row ?? null
}

/** Soft delete - historical invoice lines still point at this product. */
export async function softDeleteProduct(ctx: Ctx, id: string) {
  const [row] = await db.update(product)
    .set({ deletedAt: new Date(), isActive: false })
    .where(and(scope(ctx), eq(product.id, id)))
    .returning()
  return row ?? null
}

/** Creates the branch's stock row on first use. */
export async function ensureInventoryItem(branchId: string, productId: string, minStockLevel = 5) {
  const existing = await db.select().from(inventoryItem)
    .where(and(eq(inventoryItem.branchId, branchId), eq(inventoryItem.productId, productId)))
    .limit(1)

  if (existing[0]) return existing[0]

  const [row] = await db.insert(inventoryItem)
    .values({ branchId, productId, currentStock: 0, minStockLevel })
    .returning()
  return row!
}

/**
 * Stock in. Ledger row and counter move together, so the two can never
 * disagree about what is on the shelf.
 */
export async function recordPurchase(ctx: Ctx, input: {
  branchId: string
  productId: string
  quantity: number
  unitCost?: string | null
  notes?: string | null
}) {
  const item = await ensureInventoryItem(input.branchId, input.productId)

  return db.transaction(async (tx) => {
    const [updated] = await tx.update(inventoryItem)
      .set({
        currentStock: sql`${inventoryItem.currentStock} + ${input.quantity}`,
        updatedAt: new Date(),
      })
      .where(eq(inventoryItem.id, item.id))
      .returning()

    await tx.insert(inventoryTransaction).values({
      inventoryItemId: item.id,
      type: 'purchase',
      quantity: input.quantity,
      unitCost: input.unitCost ?? null,
      performedBy: ctx.userId,
      notes: input.notes ?? null,
    })

    return updated!
  })
}

export async function setMinStockLevel(branchId: string, productId: string, level: number) {
  const item = await ensureInventoryItem(branchId, productId)
  const [row] = await db.update(inventoryItem)
    .set({ minStockLevel: level, updatedAt: new Date() })
    .where(eq(inventoryItem.id, item.id))
    .returning()
  return row!
}

export async function transactions(ctx: Ctx, branchId: string, productId?: string, limit = 50) {
  return db
    .select({
      id: inventoryTransaction.id,
      type: inventoryTransaction.type,
      quantity: inventoryTransaction.quantity,
      unitCost: inventoryTransaction.unitCost,
      referenceId: inventoryTransaction.referenceId,
      notes: inventoryTransaction.notes,
      createdAt: inventoryTransaction.createdAt,
      productName: product.name,
    })
    .from(inventoryTransaction)
    .innerJoin(inventoryItem, eq(inventoryItem.id, inventoryTransaction.inventoryItemId))
    .innerJoin(product, eq(product.id, inventoryItem.productId))
    .where(and(
      eq(inventoryItem.branchId, branchId),
      eq(product.franchiseId, ctx.franchiseId),
      productId ? eq(product.id, productId) : undefined,
    ))
    .orderBy(desc(inventoryTransaction.createdAt))
    .limit(limit)
}

/**
 * The report the spec asks for: most sold, then least sold, then NEVER sold.
 *
 * The "never sold" tail is only possible because invoice_item carries a real
 * product_id FK - you cannot LEFT JOIN a catalogue to a name string. This is
 * the report that made that column non-negotiable.
 */
export async function salesReport(ctx: Ctx, branchId: string, from: Date, to: Date) {
  return db
    .select({
      productId: product.id,
      name: product.name,
      brand: product.brand,
      unitsSold: sql<number>`coalesce(sum(case when ${invoice.id} is not null then ${invoiceItem.quantity} else 0 end), 0)::int`,
      revenue: sql<string>`coalesce(sum(case when ${invoice.id} is not null then ${invoiceItem.lineTotal} else 0 end), 0)::text`,
      currentStock: sql<number>`coalesce(max(${inventoryItem.currentStock}), 0)::int`,
      /**
       * Enough to answer the two questions this report exists for: what is
       * about to run out, and how much cash is sitting on a shelf not moving.
       * Both need the cost price and the branch's own minimum level.
       */
      minStockLevel: sql<number>`coalesce(max(${inventoryItem.minStockLevel}), 0)::int`,
      costPrice: product.costPrice,
      sellingPrice: product.sellingPrice,
    })
    .from(product)
    .leftJoin(
      inventoryItem,
      and(eq(inventoryItem.productId, product.id), eq(inventoryItem.branchId, branchId)),
    )
    .leftJoin(invoiceItem, eq(invoiceItem.productId, product.id))
    // Joining the invoice here rather than filtering in WHERE is what keeps
    // never-sold products in the result. A WHERE on invoice.status would drop
    // every row whose join produced no invoice - and those rows ARE the report.
    .leftJoin(
      invoice,
      and(
        eq(invoice.id, invoiceItem.invoiceId),
        eq(invoice.branchId, branchId),
        eq(invoice.status, 'completed'),
        gte(invoice.createdAt, from),
        lt(invoice.createdAt, to),
      ),
    )
    .where(scope(ctx))
    .groupBy(product.id, product.name, product.brand, product.costPrice, product.sellingPrice)
    .orderBy(
      desc(sql`coalesce(sum(case when ${invoice.id} is not null then ${invoiceItem.quantity} else 0 end), 0)`),
      asc(product.name),
    )
}

export async function lowStockCount(ctx: Ctx, branchId: string) {
  const rows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(inventoryItem)
    .innerJoin(product, eq(product.id, inventoryItem.productId))
    .where(and(
      scope(ctx),
      eq(inventoryItem.branchId, branchId),
      eq(product.isActive, true),
      lte(inventoryItem.currentStock, inventoryItem.minStockLevel),
    ))
  return Number(rows[0]?.n ?? 0)
}

export async function stockValue(ctx: Ctx, branchId: string) {
  const rows = await db
    .select({
      value: sql<string>`coalesce(sum(${inventoryItem.currentStock} * ${product.costPrice}), 0)::text`,
    })
    .from(inventoryItem)
    .innerJoin(product, eq(product.id, inventoryItem.productId))
    .where(and(scope(ctx), eq(inventoryItem.branchId, branchId)))
  return rows[0]?.value ?? '0'
}

