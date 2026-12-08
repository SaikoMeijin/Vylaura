import { z } from 'zod'
import { currentMonth } from '../../lib/period.js'

const uuid = z.string().uuid()
const money = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Enter an amount like 250 or 250.00')

export const listProductsSchema = z.object({
  search: z.string().trim().max(120).optional(),
  lowStockOnly: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  includeInactive: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  branchId: uuid.optional(),
})

export const createProductSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(120),
  brand: z.string().trim().max(80).nullable().optional(),
  category: z.string().trim().max(60).nullable().optional(),
  sku: z.string().trim().max(60).nullable().optional(),
  costPrice: money,
  sellingPrice: money,
  mrp: money.nullable().optional(),
})

export const updateProductSchema = createProductSchema
  .extend({ isActive: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' })

export const purchaseSchema = z.object({
  productId: uuid,
  quantity: z.number().int().min(1).max(10_000),
  unitCost: money.nullable().optional(),
  notes: z.string().trim().max(300).nullable().optional(),
  branchId: uuid.optional(),
})

export const minStockSchema = z.object({
  productId: uuid,
  minStockLevel: z.number().int().min(0).max(10_000),
  branchId: uuid.optional(),
})

/**
 * Lazy defaults, evaluated per request.
 *
 * A module-scope `new Date()` is captured once at import. A container that
 * stays up across a month boundary would keep defaulting to the month it
 * booted in, and a parameterless call would silently return the wrong month
 * until someone restarted the process.
 */
export const salesReportSchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100).default(() => currentMonth().year),
  month: z.coerce.number().int().min(1).max(12).default(() => currentMonth().month),
  branchId: uuid.optional(),
})

export type ListProductsQuery = z.infer<typeof listProductsSchema>
export type SalesReportQuery = z.infer<typeof salesReportSchema>
