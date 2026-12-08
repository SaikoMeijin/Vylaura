import { z } from 'zod'

const uuid = z.string().uuid()
const money = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Enter an amount like 499 or 499.00')
const percent = z.string().regex(/^\d{1,3}(\.\d{1,2})?$/, 'Enter a percentage like 15 or 15.00')
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time, e.g. 13:00')
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')

export const serviceGenderSchema = z.enum(['male', 'female', 'unisex'])

// --- categories -------------------------------------------------------------
export const createCategorySchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(60),
  sortOrder: z.number().int().min(0).max(9999).optional(),
})

export const updateCategorySchema = createCategorySchema
  .extend({ isActive: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' })

// --- services ---------------------------------------------------------------
export const listServicesSchema = z.object({
  categoryId: uuid.optional(),
  /** Pass the customer's gender; unisex services are always included. */
  gender: z.enum(['male', 'female']).optional(),
  search: z.string().trim().max(120).optional(),
  includeInactive: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  branchId: uuid.optional(),
})

export const createServiceSchema = z.object({
  categoryId: uuid,
  name: z.string().trim().min(1, 'Enter a name.').max(120),
  gender: serviceGenderSchema.default('unisex'),
  price: money,
  /** For "starting at" items - the receptionist enters the real amount. */
  isPriceVariable: z.boolean().default(false),
  /**
   * MEMBERSHIP BENEFIT POOLS. Which benefit, if any, may be spent here.
   *
   * Not derivable from the category - "Haircut & Styling" holds a Rs 149 kids
   * cut, a Rs 2,499 perm and a hair wash - so the owner states it per service.
   * The two pools are independent: D-Tan is a standard benefit on Silver and
   * Gold and a premium one on Royal, so it belongs to both.
   */
  isBasicHaircut: z.boolean().default(false),
  inStandardPool: z.boolean().default(false),
  inPremiumPool: z.boolean().default(false),
  /**
   * A STANDING DISCOUNT on this service, "0.00" for none.
   *
   * It applies whenever the service is billed and suppresses off-peak and
   * seasonal on its own line, so a customer never gets two discounts on one
   * item. Capped at 100 - a service cannot cost less than nothing, and the
   * pricing engine clamps it too.
   */
  discountPercent: z.string()
    .regex(/^\d{1,3}(\.\d{1,2})?$/, 'Enter a percentage like 10 or 12.50')
    .refine((v) => Number(v) <= 100, 'A discount cannot be more than 100%.')
    .default('0.00'),
  /** null or omitted = available at every branch. */
  branchId: uuid.nullable().optional(),
})

export const updateServiceSchema = createServiceSchema
  .extend({ isActive: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' })

// --- combos -----------------------------------------------------------------
export const listCombosSchema = z.object({
  gender: z.enum(['male', 'female']).optional(),
  /** Over the combo's own name, matching the services list above. */
  search: z.string().trim().max(120).optional(),
  includeInactive: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  branchId: uuid.optional(),
})

export const createComboSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(160),
  gender: serviceGenderSchema.default('unisex'),
  comboPrice: money,
  branchId: uuid.nullable().optional(),
  services: z
    .array(z.object({ serviceId: uuid, quantity: z.number().int().min(1).max(20).default(1) }))
    .min(2, 'A combo needs at least two services.'),
})

export const updateComboSchema = createComboSchema
  .extend({ isActive: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' })

// --- discount rules ---------------------------------------------------------
export const createDiscountRuleSchema = z.object({
  type: z.enum(['off_peak', 'seasonal']),
  name: z.string().trim().min(1, 'Enter a name.').max(120),
  percentOff: percent,
  branchId: uuid.nullable().optional(),
  /** 0 = Sunday .. 6 = Saturday. Omit for every day. */
  daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).nullable().optional(),
  startTime: hhmm.nullable().optional(),
  endTime: hhmm.nullable().optional(),
  startsOn: isoDate.nullable().optional(),
  endsOn: isoDate.nullable().optional(),
}).refine(
  (v) => (v.startTime == null) === (v.endTime == null),
  { message: 'Set both a start and an end time, or neither.', path: ['endTime'] },
).refine(
  (v) => !v.startsOn || !v.endsOn || v.startsOn <= v.endsOn,
  { message: 'The end date must be on or after the start date.', path: ['endsOn'] },
)

export const updateDiscountRuleSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  percentOff: percent.optional(),
  isActive: z.boolean().optional(),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).nullable().optional(),
  startTime: hhmm.nullable().optional(),
  endTime: hhmm.nullable().optional(),
  startsOn: isoDate.nullable().optional(),
  endsOn: isoDate.nullable().optional(),
}).refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' })

export type ListServicesQuery = z.infer<typeof listServicesSchema>
export type ListCombosQuery = z.infer<typeof listCombosSchema>
export type CreateServiceInput = z.infer<typeof createServiceSchema>
export type CreateComboInput = z.infer<typeof createComboSchema>
