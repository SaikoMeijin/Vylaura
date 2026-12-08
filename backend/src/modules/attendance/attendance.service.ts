import type { Ctx } from '../../lib/context.js'
import { resolveBranchScope } from '../../lib/context.js'
import { businessRule, notFound } from '../../lib/errors.js'
import { localDateTime } from '../../lib/period.js'
import * as repo from './attendance.repo.js'
import type {
  AttendanceHistoryQuery, AttendanceSheetQuery, MarkAttendanceInput,
} from './attendance.schema.js'

/** Hours between two instants, or null while a shift is still open. */
function hoursBetween(inAt: Date | null, outAt: Date | null): string | null {
  if (!inAt || !outAt) return null
  const ms = outAt.getTime() - inAt.getTime()
  if (ms <= 0) return null
  return (ms / 3_600_000).toFixed(2)
}

/**
 * The day's sheet: every active person, whether or not they have been marked.
 *
 * `unmarked` is counted and returned rather than left for the screen to work
 * out, because "who have I not dealt with yet" is the only question this page
 * is opened to answer, and it is the number that decides whether the owner is
 * finished.
 */
export async function sheet(ctx: Ctx, query: AttendanceSheetQuery) {
  const branchId = resolveBranchScope(ctx, query.branchId)
  const rows = await repo.sheetForDay(ctx, branchId, query.date)

  const people = rows.map((r) => ({
    staffId: r.staffId,
    staffName: r.staffName,
    branchId: r.branchId,
    /** Null means nobody has marked this person for this day yet. */
    status: r.status ?? null,
    checkInAt: r.checkInAt,
    checkOutAt: r.checkOutAt,
    hours: hoursBetween(r.checkInAt, r.checkOutAt),
    notes: r.notes ?? null,
  }))

  return {
    date: query.date,
    people,
    summary: {
      total: people.length,
      present: people.filter((p) => p.status === 'present').length,
      absent: people.filter((p) => p.status === 'absent').length,
      leave: people.filter((p) => p.status === 'leave').length,
      unmarked: people.filter((p) => p.status === null).length,
    },
  }
}

/**
 * Marks one person for one day.
 *
 * ABSENT AND LEAVE CARRY NO TIMES. Somebody who did not come in has no arrival
 * time, and letting one through would leave a row saying they were absent from
 * 09:00 to 18:00 - which reads as a shift.
 *
 * Leaving is refused before arriving. It is the one mistake this screen can
 * make that produces a plausible negative shift, and negative hours would
 * spread into any payroll figure built on this later.
 */
export async function mark(ctx: Ctx, input: MarkAttendanceInput) {
  const person = await repo.findStaff(ctx, input.staffId)
  if (!person) throw notFound('Staff member')

  // A branch-scoped user may only mark their own branch's people.
  if (ctx.branchId && person.branchId !== ctx.branchId) {
    throw notFound('Staff member')
  }

  const away = input.status !== 'present'
  if (away && (input.checkIn || input.checkOut)) {
    throw businessRule(
      `Somebody marked ${input.status} has no arrival or leaving time.`,
    )
  }

  const checkInAt = away || !input.checkIn
    ? null
    : localDateTime(input.date, input.checkIn)
  const checkOutAt = away || !input.checkOut
    ? null
    : localDateTime(input.date, input.checkOut)

  if (checkInAt && checkOutAt && checkOutAt.getTime() <= checkInAt.getTime()) {
    throw businessRule('Leaving time has to be after arrival time.')
  }
  if (checkOutAt && !checkInAt) {
    throw businessRule('Enter the arrival time before the leaving time.')
  }

  const row = await repo.mark(ctx, {
    staffId: input.staffId,
    branchId: person.branchId,
    workDate: input.date,
    status: input.status,
    checkInAt,
    checkOutAt,
    notes: input.notes ?? null,
  })

  return {
    staffId: row.staffId,
    staffName: person.name,
    date: row.workDate,
    status: row.status,
    checkInAt: row.checkInAt,
    checkOutAt: row.checkOutAt,
    hours: hoursBetween(row.checkInAt, row.checkOutAt),
    notes: row.notes,
  }
}

/** Undoes a mark, so the person reads as unmarked again. */
export async function clear(ctx: Ctx, staffId: string, date: string) {
  const person = await repo.findStaff(ctx, staffId)
  if (!person) throw notFound('Staff member')
  if (ctx.branchId && person.branchId !== ctx.branchId) {
    throw notFound('Staff member')
  }

  const row = await repo.clear(ctx, staffId, date)
  if (!row) throw notFound('Attendance record')
  return { staffId, date }
}

/**
 * One person's attendance across a range, with the totals an owner counts.
 *
 * `daysPresent` counts marked days only. A day nobody marked is NOT an
 * absence - it is a day the sheet was never filled in, and reporting the two
 * as the same thing would invent absences every time the salon forgot.
 */
export async function history(ctx: Ctx, staffId: string, query: AttendanceHistoryQuery) {
  const person = await repo.findStaff(ctx, staffId)
  if (!person) throw notFound('Staff member')

  const rows = await repo.historyFor(ctx, staffId, query.from, query.to)

  const totalHours = rows.reduce(
    (sum, r) => sum + Math.round(Number(r.hours ?? '0') * 100),
    0,
  )

  return {
    staff: { id: person.id, name: person.name },
    from: query.from,
    to: query.to,
    days: rows,
    totals: {
      daysPresent: rows.filter((r) => r.status === 'present').length,
      daysAbsent: rows.filter((r) => r.status === 'absent').length,
      daysLeave: rows.filter((r) => r.status === 'leave').length,
      hours: (totalHours / 100).toFixed(2),
    },
  }
}
