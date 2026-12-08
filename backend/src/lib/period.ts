/**
 * Period boundaries in SALON-LOCAL time.
 *
 * Railway runs containers in UTC. "Today" and "this month" for a Mumbai salon
 * are not the UTC day and month - IST is UTC+5:30, so the UTC day rolls over at
 * 5:30 AM local. A dashboard built on UTC boundaries would show the previous
 * day's takings until half past five every morning, and on the 1st of the month
 * the revenue goal would still be counting the old month. Both are the kind of
 * bug an owner notices before you do.
 *
 * India has no daylight saving, so a fixed offset is correct and stays correct.
 */

export const IST_OFFSET_MINUTES = 330
export const SALON_TZ = 'Asia/Kolkata'

const MS_PER_MINUTE = 60_000

/** The calendar date in the salon's timezone, as {year, month, day}. */
export function localDateParts(at: Date, offsetMinutes = IST_OFFSET_MINUTES) {
  const shifted = new Date(at.getTime() + offsetMinutes * MS_PER_MINUTE)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1, // 1-12
    day: shifted.getUTCDate(),
  }
}

/** The UTC instant at which a given local calendar day begins. */
function localMidnight(
  year: number, month: number, day: number, offsetMinutes = IST_OFFSET_MINUTES,
): Date {
  return new Date(Date.UTC(year, month - 1, day) - offsetMinutes * MS_PER_MINUTE)
}

export function startOfDay(at: Date, offsetMinutes = IST_OFFSET_MINUTES): Date {
  const { year, month, day } = localDateParts(at, offsetMinutes)
  return localMidnight(year, month, day, offsetMinutes)
}

export function startOfMonth(at: Date, offsetMinutes = IST_OFFSET_MINUTES): Date {
  const { year, month } = localDateParts(at, offsetMinutes)
  return localMidnight(year, month, 1, offsetMinutes)
}

export function startOfNextMonth(at: Date, offsetMinutes = IST_OFFSET_MINUTES): Date {
  const { year, month } = localDateParts(at, offsetMinutes)
  return month === 12
    ? localMidnight(year + 1, 1, 1, offsetMinutes)
    : localMidnight(year, month + 1, 1, offsetMinutes)
}

/** Half-open [from, to) for a named month, in local time. */
export function monthRange(
  year: number, month: number, offsetMinutes = IST_OFFSET_MINUTES,
): { from: Date; to: Date } {
  const from = localMidnight(year, month, 1, offsetMinutes)
  const to = month === 12
    ? localMidnight(year + 1, 1, 1, offsetMinutes)
    : localMidnight(year, month + 1, 1, offsetMinutes)
  return { from, to }
}

/**
 * The UTC instant at which a local calendar date (YYYY-MM-DD) begins.
 *
 * A date picker hands back a bare date, and treating it as UTC midnight is off
 * by the whole offset: "to = 1 September" became 05:30 IST on the 1st, so the
 * filter silently stopped at the end of 31 August and every bill rung up
 * during the 1st was missing. Use this for the start of a range, and the start
 * of the FOLLOWING day as an exclusive end.
 */
export function localDayStart(
  date: string,
  offsetMinutes = IST_OFFSET_MINUTES,
): Date {
  const [y, m, d] = date.split('-').map(Number)
  return localMidnight(y!, m!, d!, offsetMinutes)
}

/**
 * The UTC instant for a salon-local date and time, "YYYY-MM-DD" + "HH:mm".
 *
 * Backdating a missed bill is entered as the wall-clock time the salon
 * actually served the customer, and that is the only reading of it that is
 * ever correct. Sending an ISO instant from the browser instead would be
 * whatever timezone the owner's laptop happens to be in - which is IST until
 * the day it is not, and then a bill silently lands five and a half hours out
 * and in the wrong day's takings.
 *
 * Same shape and the same reason as localDayStart() above.
 */
export function localDateTime(
  date: string,
  time: string,
  offsetMinutes = IST_OFFSET_MINUTES,
): Date {
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  return new Date(
    Date.UTC(y!, m! - 1, d!, hh!, mm!) - offsetMinutes * MS_PER_MINUTE,
  )
}

/** Today in the salon's timezone, as YYYY-MM-DD. */
export function todayLocal(at = new Date(), offsetMinutes = IST_OFFSET_MINUTES): string {
  const { year, month, day } = localDateParts(at, offsetMinutes)
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/**
 * Adds whole days to a local calendar date, as YYYY-MM-DD.
 *
 * Memberships run for a fixed number of DAYS, so this is plain calendar
 * arithmetic with no month-length clamping to get wrong. Built on Date.UTC so
 * it rolls over months and leap years correctly.
 */
export function addDaysLocal(from: string, days: number): string {
  const [y, m, d] = from.split('-').map(Number)
  const shifted = new Date(Date.UTC(y!, m! - 1, d! + days))
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`
}

/** The current local month, for defaulting query parameters. */
export function currentMonth(at = new Date(), offsetMinutes = IST_OFFSET_MINUTES) {
  const { year, month } = localDateParts(at, offsetMinutes)
  return { year, month }
}
