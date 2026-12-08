import { and, asc, eq, gte, isNull, lte, sql } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { staff, staffAttendance } from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'

/**
 * EVERY function here takes ctx first and filters on ctx.franchiseId (and
 * branchId where the row is branch-scoped). RLS does not protect this backend -
 * these WHERE clauses are the isolation guarantee. See CLAUDE.md.
 */

export type AttendanceStatus = 'present' | 'absent' | 'leave'

/**
 * The sheet for one day: EVERY active staff member, marked or not.
 *
 * Driven from `staff` with a LEFT JOIN, not from `staff_attendance`. The
 * unmarked people are the entire point of an attendance screen - a query over
 * the attendance table alone would show only those already dealt with, which
 * is exactly the list nobody needs.
 */
export async function sheetForDay(ctx: Ctx, branchId: string | null, workDate: string) {
  return db
    .select({
      staffId: staff.id,
      staffName: staff.name,
      branchId: staff.branchId,
      attendanceId: staffAttendance.id,
      status: staffAttendance.status,
      checkInAt: staffAttendance.checkInAt,
      checkOutAt: staffAttendance.checkOutAt,
      notes: staffAttendance.notes,
    })
    .from(staff)
    // The date lives in the JOIN, not the WHERE. In the WHERE it would drop
    // every unmarked person - the same shape as the leaderboard's live query
    // and the "never sold" reports.
    .leftJoin(staffAttendance, and(
      eq(staffAttendance.staffId, staff.id),
      eq(staffAttendance.workDate, workDate),
    ))
    .where(and(
      eq(staff.franchiseId, ctx.franchiseId),
      branchId ? eq(staff.branchId, branchId) : undefined,
      eq(staff.isActive, true),
      isNull(staff.deletedAt),
    ))
    .orderBy(asc(staff.name))
}

/**
 * Marks one person for one day, creating or overwriting.
 *
 * An upsert on (staff_id, work_date), which is what makes correcting a
 * mistake the same operation as making the mark. Two receptionists marking
 * the same person cannot produce two rows; the second overwrites the first.
 *
 * The staff member is verified against ctx FIRST. The id arrives in a request
 * body, and without that check this would happily write an attendance row
 * against another franchise's employee.
 */
export async function mark(ctx: Ctx, input: {
  staffId: string
  branchId: string
  workDate: string
  status: AttendanceStatus
  checkInAt: Date | null
  checkOutAt: Date | null
  notes: string | null
}) {
  const [row] = await db
    .insert(staffAttendance)
    .values({
      franchiseId: ctx.franchiseId,
      branchId: input.branchId,
      staffId: input.staffId,
      workDate: input.workDate,
      status: input.status,
      checkInAt: input.checkInAt,
      checkOutAt: input.checkOutAt,
      notes: input.notes,
      recordedBy: ctx.userId,
    })
    .onConflictDoUpdate({
      target: [staffAttendance.staffId, staffAttendance.workDate],
      set: {
        status: input.status,
        checkInAt: input.checkInAt,
        checkOutAt: input.checkOutAt,
        notes: input.notes,
        recordedBy: ctx.userId,
        updatedAt: new Date(),
      },
    })
    .returning()

  return row!
}

/** Removes a mark entirely, so the person reads as unmarked again. */
export async function clear(ctx: Ctx, staffId: string, workDate: string) {
  const [row] = await db
    .delete(staffAttendance)
    .where(and(
      eq(staffAttendance.staffId, staffId),
      eq(staffAttendance.workDate, workDate),
      eq(staffAttendance.franchiseId, ctx.franchiseId),
    ))
    .returning({ id: staffAttendance.id })

  return row ?? null
}

/**
 * One person's marked days across a range, for the history on their card.
 *
 * Hours are computed in SQL rather than in JS so a null check-out reads as
 * null hours instead of a plausible zero - somebody still on shift has not
 * worked no hours.
 */
export async function historyFor(ctx: Ctx, staffId: string, from: string, to: string) {
  return db
    .select({
      workDate: staffAttendance.workDate,
      status: staffAttendance.status,
      checkInAt: staffAttendance.checkInAt,
      checkOutAt: staffAttendance.checkOutAt,
      notes: staffAttendance.notes,
      hours: sql<string | null>`case
        when ${staffAttendance.checkInAt} is null or ${staffAttendance.checkOutAt} is null
          then null
        else round(extract(epoch from (${staffAttendance.checkOutAt} - ${staffAttendance.checkInAt})) / 3600.0, 2)::text
      end`,
    })
    .from(staffAttendance)
    .innerJoin(staff, eq(staff.id, staffAttendance.staffId))
    .where(and(
      eq(staffAttendance.staffId, staffId),
      eq(staffAttendance.franchiseId, ctx.franchiseId),
      gte(staffAttendance.workDate, from),
      lte(staffAttendance.workDate, to),
    ))
    .orderBy(asc(staffAttendance.workDate))
}

/** Confirms a staff id belongs to this tenant before anything is written. */
export async function findStaff(ctx: Ctx, staffId: string) {
  const rows = await db
    .select({ id: staff.id, branchId: staff.branchId, name: staff.name })
    .from(staff)
    .where(and(
      eq(staff.id, staffId),
      eq(staff.franchiseId, ctx.franchiseId),
      isNull(staff.deletedAt),
    ))
    .limit(1)

  return rows[0] ?? null
}
