import { AppError } from './errors.js'

/**
 * Indian mobile numbers, normalised to exactly 10 digits on write.
 *
 * This is not fussiness. A receptionist typing fast during a rush enters the
 * same customer as "+91 98765 43210", "098765 43210" and "9876543210" across
 * three visits. Without normalisation that is three customer records, the
 * lookup on the billing screen misses, visit counts are wrong, and
 * segmentation quietly falls apart. The CHECK constraint on customer.phone is
 * the backstop; this is the front line.
 *
 * The 91 country code is prepended only at the moment of calling the WhatsApp
 * API - never stored.
 */

const VALID = /^[6-9][0-9]{9}$/

export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '')

  let local = digits

  // "919876543210" -> "9876543210". Length-gated on purpose: "9198765432" is
  // itself a valid 10-digit number starting 91 and must not be truncated.
  if (local.length === 12 && local.startsWith('91')) {
    local = local.slice(2)
  } else if (local.length === 13 && local.startsWith('091')) {
    local = local.slice(3)
  } else if (local.length === 11 && local.startsWith('0')) {
    local = local.slice(1)
  }

  if (!VALID.test(local)) {
    throw new AppError(
      'VALIDATION_FAILED',
      'Enter a 10-digit mobile number starting with 6, 7, 8 or 9.',
      { phone: raw },
    )
  }

  return local
}

/** True if the input can be normalised. Never throws. */
export function isValidPhone(raw: string): boolean {
  try {
    normalizePhone(raw)
    return true
  } catch {
    return false
  }
}

/**
 * A phone number safe to put in a log line: "98765 43210" -> "98xxxxx210".
 *
 * Logs are retained, shipped to a provider and read by people who have no
 * business seeing a customer's number. Enough is kept to correlate a delivery
 * failure with a record; not enough to contact anybody.
 */
export function maskPhone(raw: string | null | undefined): string {
  if (!raw) return 'unknown'
  const digits = raw.replace(/\D/g, '')
  if (digits.length < 6) return 'redacted'
  return `${digits.slice(0, 2)}${'x'.repeat(digits.length - 5)}${digits.slice(-3)}`
}

/** 10 digits -> the format the Meta WhatsApp Cloud API expects. */
export function toWhatsAppNumber(stored: string): string {
  return `91${stored}`
}
