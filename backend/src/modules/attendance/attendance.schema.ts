import { z } from 'zod'
import { todayLocal } from '../../lib/period.js'

const uuid = z.string().uuid()

/** A salon-local calendar date, as the picker hands it over. */
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')

/** HH:mm on a 24-hour clock, or null for "not recorded". */
const localTime = z.string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 09:30')
  .nullable()

export const attendanceSheetSchema = z.object({
  /**
   * Lazy default, evaluated per request.
   *
   * A module-scope date is captured once at import, so a container left up
   * overnight would keep serving yesterday's sheet - and the salon would mark
   * attendance against the wrong day without anything looking wrong.
   */
  date: localDate.default(() => todayLocal()),
  branchId: uuid.optional(),
})

/**
 * Marking one person for one day.
 *
 * Times are a WALL CLOCK, not instants, and are resolved against salon time on
 * the server - the same reasoning as the backdated-bill field. A browser-built
 * timestamp would carry whatever timezone the machine is in.
 */
export const markAttendanceSchema = z.object({
  staffId: uuid,
  date: localDate.default(() => todayLocal()),
  status: z.enum(['present', 'absent', 'leave']).default('present'),
  checkIn: localTime.optional(),
  checkOut: localTime.optional(),
  notes: z.string().trim().max(200).nullable().optional(),
})

/** The staff id is a path parameter; only the day comes in the query. */
export const clearAttendanceSchema = z.object({
  date: localDate,
})

/**
 * One person's history. Both ends required and inclusive - a range with an
 * implied end is the kind of default that quietly returns a year of rows.
 */
export const attendanceHistorySchema = z.object({
  from: localDate,
  to: localDate,
}).refine((v) => v.from <= v.to, {
  message: 'The start date must not be after the end date.',
  path: ['from'],
})

export type AttendanceSheetQuery = z.infer<typeof attendanceSheetSchema>
export type MarkAttendanceInput = z.infer<typeof markAttendanceSchema>
export type ClearAttendanceInput = z.infer<typeof clearAttendanceSchema>
export type AttendanceHistoryQuery = z.infer<typeof attendanceHistorySchema>
