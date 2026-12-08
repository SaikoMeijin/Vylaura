import type { ActiveRule } from './pricing.js'

/**
 * Decides which discount rules are live at a given instant.
 *
 * TIMEZONE WARNING: an off-peak window of "1 PM to 4 PM" means 1 PM in the
 * salon, not 1 PM UTC. Railway runs containers in UTC, so evaluating this with
 * plain getHours() would apply the afternoon discount at 6:30 PM IST and skip
 * it at lunchtime - a bug that only shows up in production and looks like the
 * rules engine is randomly broken. Everything here is evaluated in
 * Asia/Kolkata.
 */
export const SALON_TZ = 'Asia/Kolkata'

export type StoredRule = {
  id: string
  name: string
  type: 'off_peak' | 'seasonal'
  percentOff: string
  /** 0 = Sunday .. 6 = Saturday. null/empty = every day. */
  daysOfWeek: number[] | null
  /** "13:00:00" or "13:00" */
  startTime: string | null
  endTime: string | null
  /** "2026-08-01" */
  startsOn: string | null
  endsOn: string | null
  isActive: boolean
}

type LocalParts = { weekday: number; minutes: number; date: string }

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Converts an instant into salon-local weekday, minute-of-day, and date. */
export function localParts(at: Date, timeZone = SALON_TZ): LocalParts {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })

  const parts = Object.fromEntries(
    fmt.formatToParts(at).map((p) => [p.type, p.value]),
  ) as Record<string, string>

  const hour = Number(parts.hour === '24' ? '0' : parts.hour)

  return {
    weekday: WEEKDAYS.indexOf(parts.weekday!),
    minutes: hour * 60 + Number(parts.minute),
    date: `${parts.year}-${parts.month}-${parts.day}`,
  }
}

function toMinutes(time: string): number {
  const [h, m] = time.split(':')
  return Number(h) * 60 + Number(m ?? 0)
}

export function isRuleActiveAt(rule: StoredRule, at: Date, timeZone = SALON_TZ): boolean {
  if (!rule.isActive) return false

  const { weekday, minutes, date } = localParts(at, timeZone)

  // Seasonal validity window (inclusive on both ends).
  if (rule.startsOn && date < rule.startsOn) return false
  if (rule.endsOn && date > rule.endsOn) return false

  // Weekday restriction.
  if (rule.daysOfWeek && rule.daysOfWeek.length > 0 && !rule.daysOfWeek.includes(weekday)) {
    return false
  }

  // Time window. Both ends must be set to mean anything.
  if (rule.startTime && rule.endTime) {
    const start = toMinutes(rule.startTime)
    const end = toMinutes(rule.endTime)

    // A window that wraps past midnight (22:00 -> 02:00) is two ranges.
    const inWindow =
      start <= end
        ? minutes >= start && minutes < end
        : minutes >= start || minutes < end

    if (!inWindow) return false
  }

  return true
}

export function activeRulesAt(rules: StoredRule[], at: Date, timeZone = SALON_TZ): ActiveRule[] {
  return rules
    .filter((r) => isRuleActiveAt(r, at, timeZone))
    .map((r) => ({ id: r.id, name: r.name, type: r.type, percentOff: r.percentOff }))
}
