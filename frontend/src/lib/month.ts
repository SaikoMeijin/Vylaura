/**
 * The reporting month, in SALON-LOCAL time.
 *
 * Every month-scoped screen (staff payouts, leaderboard, reports) has to agree
 * on which month "now" is. The browser's own month would put an owner
 * travelling abroad on a different period to the one their branch is billing
 * in - and on the payout screen that means settling up against the wrong
 * month. India has no daylight saving, so this stays correct year round.
 *
 * Mirrors lib/period.ts on the backend, which computes the same boundaries in
 * SQL. Keep the two in step.
 */

export type Period = { year: number; month: number };

export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** The current month in Asia/Kolkata, whatever the browser thinks. */
export function istNow(): Period {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { year: get("year"), month: get("month") };
}

/**
 * Days remaining in the current salon month.
 *
 * The context a bare percentage is missing: 40% of target is behind on the
 * 28th and comfortably ahead on the 3rd.
 */
export function daysLeftInMonth(now = istNow()): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
  }).formatToParts(new Date());
  const today = Number(parts.find((p) => p.type === "day")?.value ?? 1);
  const inMonth = new Date(Date.UTC(now.year, now.month, 0)).getUTCDate();
  return Math.max(0, inMonth - today);
}

export function monthLabel(period: Period): string {
  return `${MONTHS[period.month - 1]} ${period.year}`;
}

export function isSameMonth(a: Period, b: Period): boolean {
  return a.year === b.year && a.month === b.month;
}

/**
 * Steps `delta` months, rolling the year over correctly.
 *
 * Done in absolute months rather than with a Date, which would need a
 * day-of-month and then clamp it - 31 January stepped back one month is the
 * classic way to land on 3 March.
 */
export function stepMonth(period: Period, delta: number): Period {
  const absolute = period.year * 12 + (period.month - 1) + delta;
  return { year: Math.floor(absolute / 12), month: (absolute % 12) + 1 };
}

/**
 * Refuses to point at a month that has not happened yet.
 *
 * A future month is not empty-but-harmless on a payout screen - it reads as
 * "nobody earned anything", which is a very different statement from "this
 * month has not started".
 */
export function clampToPast(period: Period, now = istNow()): Period {
  if (period.year > now.year) return now;
  if (period.year === now.year && period.month > now.month) {
    return { year: period.year, month: now.month };
  }
  return period;
}
