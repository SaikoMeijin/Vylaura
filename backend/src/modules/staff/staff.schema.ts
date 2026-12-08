import { z } from 'zod'
import { currentMonth } from '../../lib/period.js'

const uuid = z.string().uuid()

export const listStaffSchema = z.object({
  branchId: uuid.optional(),
  includeInactive: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  /**
   * Which month the revenue and commission figures cover. Lazy defaults for
   * the same reason as leaderboardSchema below - a module-scope `new Date()`
   * is captured once at import, so a container left running across a month
   * boundary would keep answering for the month it booted in, and an owner
   * would pay out against the wrong month.
   */
  year: z.coerce.number().int().min(2020).max(2100).default(() => currentMonth().year),
  month: z.coerce.number().int().min(1).max(12).default(() => currentMonth().month),
})

export const createStaffSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(120),
  phone: z.string().trim().max(20).nullable().optional(),
  /** 5.00 = 5%. Per-person, so a senior stylist can differ without a migration. */
  commissionRate: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/, 'Enter a rate like 5 or 5.00').optional(),
  branchId: uuid.optional(),
})

export const updateStaffSchema = createStaffSchema
  .extend({ isActive: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' })

/**
 * Lazy defaults, evaluated per request.
 *
 * A module-scope `new Date()` is captured once at import. A container that
 * stays up across a month boundary would keep defaulting to the month it
 * booted in, and a parameterless call would silently return the wrong month
 * until someone restarted the process.
 */
export const leaderboardSchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100).default(() => currentMonth().year),
  month: z.coerce.number().int().min(1).max(12).default(() => currentMonth().month),
  branchId: uuid.optional(),
})

/**
 * The per-staff service breakdown.
 *
 * NO DEFAULT MONTH, unlike every other query in this file - absent means all
 * time, which is the question the screen opens on. The refinement is what
 * stops "?year=2026" alone from silently meaning something nobody asked for.
 */
export const staffServicesSchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  /**
   * ONE DAY, for "what did Ramesh do on Tuesday".
   *
   * Takes precedence over year+month when both arrive, rather than being
   * refused - a picker that narrows from a month to a day naturally leaves the
   * month set, and erroring on that would make the obvious UI impossible.
   */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional(),
  branchId: uuid.optional(),
}).refine(
  (v) => v.date !== undefined || (v.year === undefined) === (v.month === undefined),
  { message: 'Give both a year and a month, or neither for all time.' },
)

export type ListStaffQuery = z.infer<typeof listStaffSchema>
export type StaffServicesQuery = z.infer<typeof staffServicesSchema>
export type LeaderboardQuery = z.infer<typeof leaderboardSchema>
