import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import { branch, appUser, staff, staffAttendance } from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import { todayLocal } from '../../lib/period.js'
import * as attendance from './attendance.service.js'

/**
 * WHO WAS HERE, AND WHEN.
 *
 * The sheet is driven from `staff`, not from `staff_attendance`, so the people
 * nobody has marked yet still appear - they are the entire reason the screen is
 * opened. The rest of this pins the two mistakes that produce a plausible but
 * wrong row: an absence carrying a shift, and a shift that ends before it
 * starts.
 */

const DAY = todayLocal()
let ctx: Ctx
let staffId = ''
let secondStaffId = ''

test('setup: a branch with staff', async () => {
  const b = (await db.select().from(branch)
    .where(isNull(branch.deletedAt))
    .orderBy(asc(branch.createdAt)).limit(1))[0]!
  const user = (await db.select().from(appUser)
    .where(and(eq(appUser.franchiseId, b.franchiseId), isNull(appUser.deletedAt)))
    .limit(1))[0]!
  const people = await db.select().from(staff)
    .where(and(
      eq(staff.branchId, b.id), isNull(staff.deletedAt), eq(staff.isActive, true),
    ))
    .orderBy(asc(staff.name)).limit(2)

  assert.ok(people.length >= 1, 'the seed needs at least one staff member')
  staffId = people[0]!.id
  secondStaffId = people[1]?.id ?? ''

  ctx = {
    userId: user.id,
    franchiseId: b.franchiseId,
    branchId: b.id,
    role: 'owner',
    email: 'attendance-e2e@test.local',
    staffId: null,
  }
})

test('the sheet lists everyone, marked or not', async () => {
  const sheet = await attendance.sheet(ctx, { date: DAY } as never)

  assert.ok(sheet.people.length >= 1)
  assert.equal(
    sheet.summary.total, sheet.people.length,
    'the summary counts the same people the sheet lists',
  )
  const mine = sheet.people.find((p) => p.staffId === staffId)
  assert.ok(mine, 'an unmarked person is still on the sheet - that is the point')
  assert.equal(mine!.status, null, 'and reads as unmarked, not as absent')
})

test('marking records the times and derives hours', async () => {
  const row = await attendance.mark(ctx, {
    staffId,
    date: DAY,
    status: 'present',
    checkIn: '09:30',
    checkOut: '18:00',
    notes: null,
  } as never)

  assert.equal(row.status, 'present')
  assert.equal(row.hours, '8.50', '09:30 to 18:00 is eight and a half hours')

  const sheet = await attendance.sheet(ctx, { date: DAY } as never)
  const mine = sheet.people.find((p) => p.staffId === staffId)!
  assert.equal(mine.status, 'present')
  assert.equal(mine.hours, '8.50')
  assert.ok(sheet.summary.present >= 1)
})

test('marking again CORRECTS rather than duplicating', async () => {
  await attendance.mark(ctx, {
    staffId, date: DAY, status: 'present', checkIn: '10:00', checkOut: '18:00',
    notes: 'came late',
  } as never)

  const rows = await db.select().from(staffAttendance)
    .where(and(
      eq(staffAttendance.staffId, staffId),
      eq(staffAttendance.workDate, DAY),
    ))

  assert.equal(rows.length, 1, 'one person, one day, one row')
  assert.equal(rows[0]!.notes, 'came late')

  const sheet = await attendance.sheet(ctx, { date: DAY } as never)
  const mine = sheet.people.find((p) => p.staffId === staffId)!
  assert.equal(mine.hours, '8.00')
})

test('an absence carries no shift', async () => {
  await assert.rejects(
    () => attendance.mark(ctx, {
      staffId, date: DAY, status: 'absent', checkIn: '09:00', checkOut: '18:00',
      notes: null,
    } as never),
    /no arrival or leaving time/,
    'a row saying somebody was absent from 09:00 to 18:00 reads as a shift',
  )

  // Without times it is accepted, and the times from the earlier mark are gone.
  const row = await attendance.mark(ctx, {
    staffId, date: DAY, status: 'absent', notes: null,
  } as never)
  assert.equal(row.status, 'absent')
  assert.equal(row.checkInAt, null, 'the previous shift must not survive')
  assert.equal(row.hours, null)
})

test('leaving before arriving is refused', async () => {
  await assert.rejects(
    () => attendance.mark(ctx, {
      staffId, date: DAY, status: 'present', checkIn: '18:00', checkOut: '09:00',
      notes: null,
    } as never),
    /after arrival/,
    'negative hours would spread into any payroll figure built on this',
  )
})

test('a check-out with no check-in is refused', async () => {
  await assert.rejects(
    () => attendance.mark(ctx, {
      staffId, date: DAY, status: 'present', checkOut: '18:00', notes: null,
    } as never),
    /arrival time before/,
  )
})

test('history totals only the days actually marked', async () => {
  await attendance.mark(ctx, {
    staffId, date: DAY, status: 'present', checkIn: '09:00', checkOut: '17:00',
    notes: null,
  } as never)

  const history = await attendance.history(ctx, staffId, { from: DAY, to: DAY } as never)

  assert.equal(history.days.length, 1)
  assert.equal(history.totals.daysPresent, 1)
  assert.equal(history.totals.hours, '8.00')
  assert.equal(
    history.totals.daysAbsent, 0,
    'an unmarked day is not an absence - it is a day nobody filled in',
  )
})

test('another franchise cannot be marked through a staff id', async () => {
  const foreign: Ctx = { ...ctx, franchiseId: '00000000-0000-4000-b000-0000000000ff' }

  await assert.rejects(
    () => attendance.mark(foreign, {
      staffId, date: DAY, status: 'present', notes: null,
    } as never),
    /not found/i,
    'the staff id arrives in a request body and must be re-scoped to the tenant',
  )
})

test('clearing puts the person back to unmarked', async () => {
  await attendance.clear(ctx, staffId, DAY)

  const sheet = await attendance.sheet(ctx, { date: DAY } as never)
  const mine = sheet.people.find((p) => p.staffId === staffId)!
  assert.equal(mine.status, null)
})

after(async () => {
  // The sheet is a record of what happened; a test fixture is not, and must
  // not sit in it.
  if (staffId) {
    await db.delete(staffAttendance)
      .where(and(
        eq(staffAttendance.staffId, staffId),
        eq(staffAttendance.workDate, DAY),
      ))
  }
  if (secondStaffId) {
    await db.delete(staffAttendance)
      .where(and(
        eq(staffAttendance.staffId, secondStaffId),
        eq(staffAttendance.workDate, DAY),
      ))
  }
  await closeDb()
})
