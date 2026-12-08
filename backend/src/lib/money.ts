/**
 * Money is handled as INTEGER PAISE everywhere inside the app, and formatted to
 * a "425.00" string only at the boundaries (DB numeric, JSON).
 *
 * Why: 0.1 + 0.2 !== 0.3 in floating point. A salon doing 100 bills a day with
 * percentage discounts will drift by rupees within a month, and the first
 * anyone notices is when a monthly report disagrees with the till.
 *
 * Number is safe here - 2^53 paise is ~90 trillion rupees.
 */

export type Paise = number

const DECIMAL = /^-?\d+(\.\d{1,2})?$/

/** "425.50" -> 42550 */
export function toPaise(amount: string): Paise {
  if (!DECIMAL.test(amount)) {
    throw new Error(`Not a valid money string: ${amount}`)
  }
  const [whole, frac = ''] = amount.split('.')
  const sign = whole!.startsWith('-') ? -1 : 1
  const w = Math.abs(Number(whole))
  const f = Number(frac.padEnd(2, '0'))
  return sign * (w * 100 + f)
}

/** 42550 -> "425.50" */
export function fromPaise(paise: Paise): string {
  const sign = paise < 0 ? '-' : ''
  const abs = Math.abs(Math.round(paise))
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

/** Percentage of an amount, rounded half-up to the nearest paisa. */
export function percentOf(paise: Paise, percent: string): Paise {
  const bps = Math.round(Number(percent) * 100) // "15.00" -> 1500 basis points
  return Math.round((paise * bps) / 10_000)
}

/**
 * Splits `total` across `weights` proportionally, guaranteeing the parts sum
 * back to exactly `total`.
 *
 * Used for combo pricing: a Rs 1800 combo containing Rs 400 / 700 / 1000
 * services splits as 342.86 / 600.00 / 857.14. Naive rounding of each share
 * would produce 1799.99 or 1800.01 - the leftover paise has to go somewhere,
 * so the largest-remainder method gives it to the shares that were rounded
 * down the most. Without this, the invoice total would not equal the sum of
 * its own lines.
 */
export function allocate(total: Paise, weights: number[]): Paise[] {
  const weightSum = weights.reduce((a, b) => a + b, 0)

  if (weightSum === 0) {
    // Degenerate case: everything free. Spread evenly, remainder to the front.
    const base = Math.floor(total / weights.length)
    const out = weights.map(() => base)
    let rem = total - base * weights.length
    for (let i = 0; rem > 0; i++, rem--) out[i % out.length]! += 1
    return out
  }

  const exact = weights.map((w) => (total * w) / weightSum)
  const floored = exact.map((n) => Math.floor(n))
  let remainder = total - floored.reduce((a, b) => a + b, 0)

  // Hand the leftover paise to the largest fractional parts first.
  const order = exact
    .map((n, i) => ({ i, frac: n - Math.floor(n) }))
    .sort((a, b) => b.frac - a.frac)

  const out = [...floored]
  for (let k = 0; remainder > 0; k++, remainder--) {
    out[order[k % order.length]!.i]! += 1
  }
  return out
}
