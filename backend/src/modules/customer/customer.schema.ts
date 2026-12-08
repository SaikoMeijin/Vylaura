import { z } from 'zod'

/**
 * Phone is deliberately a loose string here - normalizePhone() in the service
 * does the real work (stripping +91, leading zeros, spaces) and raises a clean
 * VALIDATION_FAILED if what is left is not a valid Indian mobile. Validating
 * the raw string with a strict regex here would reject "+91 98765 43210",
 * which is a perfectly reasonable thing for a receptionist to type.
 */
export const createCustomerSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(120),
  phone: z.string().trim().min(1, 'Enter a phone number.').max(20),
  gender: z.enum(['male', 'female']),
})

export const updateCustomerSchema = createCustomerSchema.partial().refine(
  (v) => Object.keys(v).length > 0,
  { message: 'Nothing to update.' },
)

export const listCustomersSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(120).optional(),
  category: z.enum(['new', 'regular']).optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  /**
   * Membership standing. A THIRD independent axis alongside category and
   * isActive - somebody can be a Regular, lapsed, and a past member all at
   * once, and each answers a different question.
   */
  membership: z.enum(['member', 'past_member']).optional(),
})

export const lookupSchema = z.object({
  phone: z.string().trim().min(1, 'Enter a phone number.').max(20),
})

export type CreateCustomerInput = z.infer<typeof createCustomerSchema>
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>
export type ListCustomersQuery = z.infer<typeof listCustomersSchema>

/**
 * Erasure is irreversible, so the request has to say why.
 *
 * Not ceremony: the reason is the only thing that later distinguishes "the
 * customer asked us to" from "somebody clicked the wrong row", and it is what
 * the audit entry carries.
 */
export const eraseCustomerSchema = z.object({
  reason: z.string().min(3).max(200),
})

/**
 * Consent is a STATE with a provenance, not a boolean.
 *
 * `source` records how the opt-in was obtained, because Meta's policy requires
 * the sender to be able to say - and "we had their number" is explicitly not an
 * answer.
 */
export const marketingConsentSchema = z.object({
  status: z.enum(['opted_in', 'opted_out']),
  source: z.enum(['counter', 'wa_inbound', 'import']).default('counter'),
})
