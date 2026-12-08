import { Router } from 'express'
import { requireCtx } from '../../lib/context.js'
import { ok } from '../../lib/respond.js'
import { validate } from '../../middleware/validate.js'
import { requireRole } from '../../middleware/rbac.js'
import { audit } from '../../lib/audit.js'
import * as attendance from './attendance.service.js'
import {
  attendanceHistorySchema, attendanceSheetSchema, clearAttendanceSchema,
  markAttendanceSchema,
  type AttendanceHistoryQuery, type AttendanceSheetQuery,
  type ClearAttendanceInput, type MarkAttendanceInput,
} from './attendance.schema.js'

export const attendanceRoutes = Router()

/**
 * Owner and Receptionist, not Staff.
 *
 * The receptionist is at the desk when people arrive, so making the owner the
 * only one who can mark arrivals means arrivals get marked at the end of the
 * day from memory, which is worse than not marking them. Staff are excluded
 * for the obvious reason: nobody signs in their own attendance.
 */
const canMark = requireRole('super_owner', 'owner', 'receptionist')

attendanceRoutes.get('/', canMark, validate(attendanceSheetSchema, 'query'), async (req, res) => {
  ok(res, await attendance.sheet(
    requireCtx(req),
    req.query as unknown as AttendanceSheetQuery,
  ))
})

attendanceRoutes.post('/', canMark, validate(markAttendanceSchema), async (req, res) => {
  const ctx = requireCtx(req)
  const body = req.body as MarkAttendanceInput
  const row = await attendance.mark(ctx, body)

  /*
   * Audited because it is a record about a PERSON that somebody else wrote,
   * and because it is the kind of row that gets quietly corrected after a
   * dispute about pay or hours. Who marked it and when is the answer.
   */
  audit(req, {
    action: 'attendance.marked',
    entity: 'staff',
    entityId: body.staffId,
    details: {
      date: row.date,
      status: row.status,
      checkIn: body.checkIn ?? null,
      checkOut: body.checkOut ?? null,
    },
  })

  ok(res, row)
})

/**
 * Undoes a mark. The ids are in the URL, not a body: a DELETE with a body is
 * awkward for every HTTP client and this one has nothing to carry but a day.
 */
attendanceRoutes.delete(
  '/:staffId',
  canMark,
  validate(clearAttendanceSchema, 'query'),
  async (req, res) => {
    const ctx = requireCtx(req)
    const staffId = String(req.params.staffId)
    const { date } = req.query as unknown as ClearAttendanceInput
    const row = await attendance.clear(ctx, staffId, date)

    audit(req, {
      action: 'attendance.cleared',
      entity: 'staff',
      entityId: staffId,
      details: { date },
    })

    ok(res, row)
  },
)

/** One person's history. Owner+, like the rest of the payroll-shaped views. */
attendanceRoutes.get(
  '/:staffId',
  requireRole('super_owner', 'owner'),
  validate(attendanceHistorySchema, 'query'),
  async (req, res) => {
    ok(res, await attendance.history(
      requireCtx(req),
      String(req.params.staffId),
      req.query as unknown as AttendanceHistoryQuery,
    ))
  },
)
