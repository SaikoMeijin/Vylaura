/**
 * Searching the menu by PRICE as well as by name.
 *
 * A receptionist at the counter often knows the number before the name - "the
 * one-sixty-nine cut" - and typing 169 used to return nothing at all, because
 * the search only ever looked at names.
 *
 * ROUNDING IS THE POINT. Real menus carry prices like 168.60 and 169.49, and
 * nobody is going to type the paise. A whole number matches everything that
 * ROUNDS to it, so 169 finds 168.60, 169.00 and 169.49 alike. Typing the paise
 * still works and then means exactly what it says.
 */

/** A bare number, optionally with up to two decimal places. */
const NUMERIC = /^\d{1,7}(\.\d{1,2})?$/

export type PriceSearch =
  /** "169" - match anything that rounds to 169. */
  | { kind: 'rounded'; value: number }
  /** "168.60" - match that price exactly. */
  | { kind: 'exact'; value: string }

/**
 * Reads a search box as a price, or decides it is not one.
 *
 * Returns null for anything that is not purely numeric, which is what keeps an
 * ordinary name search behaving exactly as it always has. The caller ORs this
 * against the name match rather than replacing it, so a service literally
 * named "99" is still found by name too.
 */
export function parsePriceSearch(term: string): PriceSearch | null {
  const trimmed = term.trim()
  if (!NUMERIC.test(trimmed)) return null

  // A trailing "." is not a decimal part - "169." is still a whole number.
  if (trimmed.includes('.')) {
    const value = Number(trimmed)
    if (!Number.isFinite(value)) return null
    return { kind: 'exact', value: value.toFixed(2) }
  }

  const value = Number(trimmed)
  if (!Number.isFinite(value)) return null
  return { kind: 'rounded', value }
}
