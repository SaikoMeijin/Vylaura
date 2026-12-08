import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import { appUser, branch } from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import * as reports from './reports.service.js'
import type { ReportKind } from './reports.service.js'
import { toExcel, toPdf, toSheets, type ReportData } from './reports.export.js'

/**
 * THE EXPORT SMOKE TEST.
 *
 * toSheets() reaches into each report with loose field access, because six
 * reports have six shapes and one switch has to know them all. That is a
 * deliberate trade, and this is the other half of it: rename a key in
 * reports.service.ts and the spreadsheet silently ships an empty column, with
 * nothing failing anywhere. Here it fails.
 *
 * Runs against the dev database rather than a fixture on purpose. A fixture
 * would only prove the fixture matches the exporter; this proves the real
 * service output does.
 */

const KINDS: ReportKind[] = [
  'executive',
  'revenue', 'services', 'staff', 'customers', 'inventory',
  'memberships', 'branches', 'franchise', 'experience',
]

/** Drains a streaming PDF so the test can assert on the real bytes. */
function render(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
}

test('every report exports to a complete sheet, spreadsheet and PDF', async () => {
  const b = (await db.select().from(branch)
    .where(isNull(branch.deletedAt)).orderBy(asc(branch.createdAt)).limit(1))[0]!
  const u = (await db.select().from(appUser)
    .where(and(eq(appUser.franchiseId, b.franchiseId), isNull(appUser.deletedAt)))
    .limit(1))[0]!

  // Super Owner so the branch comparison is reachable; branchId stays null so
  // the franchise-wide path is the one under test.
  const ctx: Ctx = {
    userId: u.id,
    franchiseId: b.franchiseId,
    branchId: null,
    role: 'super_owner',
    email: u.email,
    staffId: null,
  }

  // Whatever month the suite runs in. An empty month is a valid shape and the
  // exporters have to survive it, so nothing here depends on there being data.
  const period = {}

  const build: Record<ReportKind, () => Promise<unknown>> = {
    // Runs the other nine and synthesises them, so a break anywhere shows up
    // here first.
    executive: () => reports.executive(ctx, { branchId: b.id }),
    revenue: () => reports.revenue(ctx, period),
    services: () => reports.services(ctx, period),
    staff: () => reports.staff(ctx, period),
    customers: () => reports.customers(ctx, period),
    // Stock is per branch, so this one needs a concrete branch.
    inventory: () => reports.inventoryReport(ctx, { branchId: b.id }),
    memberships: () => reports.memberships(ctx, period),
    branches: () => reports.branches(ctx, period),
    franchise: () => reports.franchise(ctx, period),
    experience: () => reports.experience(ctx, period),
  }

  for (const kind of KINDS) {
    const data = await build[kind]() as ReportData

    assert.ok(data.label, `${kind}: report is missing its period label`)

    const insights = (data as { insights?: unknown }).insights
    assert.ok(Array.isArray(insights), `${kind}: report carries no insights array`)

    const sheets = toSheets(kind, data)
    assert.ok(sheets.length > 0, `${kind}: produced no sheets`)

    for (const sheet of sheets) {
      assert.ok(sheet.name, `${kind}: a sheet has no name`)
      // A sheet must say something: a table, a paragraph, findings or tiles.
      // The Executive Summary is written in prose and has no columns at all.
      assert.ok(
        sheet.columns.length > 0 || sheet.prose || sheet.findings?.length ||
          sheet.summary?.length,
        `${kind}/${sheet.name}: sheet is completely empty`,
      )

      // A summary tile reading "undefined" is the exact failure this test
      // exists to catch - it renders, it just says nothing.
      for (const s of sheet.summary ?? []) {
        assert.ok(
          s.value !== undefined && !String(s.value).includes('undefined'),
          `${kind}/${sheet.name}: summary "${s.label}" is undefined`,
        )
      }

      // Every declared column must actually exist on the rows it describes.
      const first = sheet.rows[0]
      if (first) {
        for (const c of sheet.columns) {
          assert.ok(
            Object.prototype.hasOwnProperty.call(first, c.key),
            `${kind}/${sheet.name}: column "${c.header}" reads a missing key "${c.key}"`,
          )
        }
      }
    }

    const xlsx = await toExcel(kind, data.label, data)
    assert.ok(xlsx.length > 0, `${kind}: empty spreadsheet`)
    // Every .xlsx is a zip.
    assert.equal(xlsx.subarray(0, 2).toString('latin1'), 'PK', `${kind}: not a zip`)

    const pdf = await render(toPdf(kind, data.label, 'Test Salon', data))
    assert.ok(pdf.length > 0, `${kind}: empty PDF`)
    assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-', `${kind}: not a PDF`)
  }
})

/**
 * PDFKit's built-in fonts are WinAnsi-encoded. A character outside that set
 * does not throw - it prints as a different glyph, which is how three minus
 * signs shipped on every invoice as stray marks before anyone noticed.
 */
test('report text stays inside what the PDF fonts can encode', async () => {
  const b = (await db.select().from(branch)
    .where(isNull(branch.deletedAt)).orderBy(asc(branch.createdAt)).limit(1))[0]!
  const u = (await db.select().from(appUser)
    .where(and(eq(appUser.franchiseId, b.franchiseId), isNull(appUser.deletedAt)))
    .limit(1))[0]!

  const ctx: Ctx = {
    userId: u.id, franchiseId: b.franchiseId, branchId: null,
    role: 'super_owner', email: u.email, staffId: null,
  }

  const data = await reports.revenue(ctx, {}) as unknown as ReportData
  const text = JSON.stringify(toSheets('revenue', data)) +
    JSON.stringify(data.insights)

  const unencodable = [...text].filter((ch) => {
    const code = ch.codePointAt(0)!
    if (code < 128) return false
    // The handful above ASCII the built-in fonts do carry and we rely on.
    return !'·°£€'.includes(ch)
  })

  assert.deepEqual(
    [...new Set(unencodable)], [],
    'these characters will print as the wrong glyph in the PDF',
  )
})

after(async () => {
  await closeDb()
})
