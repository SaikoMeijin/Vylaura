import ExcelJS from 'exceljs'
import { AppError } from '../../lib/errors.js'

/**
 * Bringing a salon's price list into Vylaura.
 *
 * TWO WAYS IN, ONE WAY TO COMMIT. A spreadsheet can be parsed exactly, and a
 * pasted menu can be structured by a model. Both land in the same draft, which
 * a person reviews and confirms before a single row is written.
 *
 * THAT REVIEW STEP IS NOT CEREMONY. Prices are money, and an import that gets
 * one wrong does not fail loudly: it produces a plausible catalogue that
 * overcharges or undercharges every customer until somebody notices. Nothing
 * here writes to the database, and nothing should.
 *
 * WHAT AN IMPORT CANNOT DECIDE. Which services belong to the Standard and
 * Premium membership pools is a business judgement, not something written on a
 * price list. Every imported row defaults to neither, and the owner ticks them
 * afterwards on the Services page.
 */

/** One row as it will appear in the review table. */
export type DraftService = {
  category: string
  name: string
  /** A money string, never a float. Blank when the row could not be read. */
  price: string
  gender: 'male' | 'female' | 'unisex'
  /** True for menu items priced "starting at". */
  isPriceVariable: boolean
  /** Populated for anything the reader was unsure about. Shown in the table. */
  warning?: string
}

export type MenuDraft = {
  rows: DraftService[]
  /** Problems worth showing above the table rather than per row. */
  issues: string[]
}

const HEADERS = [
  'Category',
  'Service',
  'Price',
  'For (men/women/unisex)',
  'Starting at? (yes/no)',
] as const

/**
 * The template a salon fills in.
 *
 * Deliberately five columns. GST rate and the membership pools are left out:
 * the rate is the same everywhere in practice and has a sensible default, and
 * the pools are a decision that belongs on the Services page with the whole
 * catalogue visible, not in a spreadsheet cell.
 */
export async function buildTemplate(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Vylaura'
  const sheet = workbook.addWorksheet('Menu')

  sheet.columns = [
    { header: HEADERS[0], key: 'category', width: 26 },
    { header: HEADERS[1], key: 'name', width: 38 },
    { header: HEADERS[2], key: 'price', width: 12 },
    { header: HEADERS[3], key: 'gender', width: 22 },
    { header: HEADERS[4], key: 'variable', width: 22 },
  ]

  sheet.getRow(1).font = { bold: true }
  sheet.getRow(1).alignment = { vertical: 'middle' }
  sheet.views = [{ state: 'frozen', ySplit: 1 }]

  // Real-looking examples, so the shape of each column is obvious without
  // anybody reading instructions.
  sheet.addRows([
    { category: 'Haircut & Styling', name: 'Any Hair Cut', price: 169, gender: 'unisex', variable: 'no' },
    { category: 'Haircut & Styling', name: 'Hair Straightening', price: 2499, gender: 'women', variable: 'yes' },
    { category: 'Colour', name: 'Global Colour', price: 1499, gender: 'unisex', variable: 'yes' },
    { category: 'Skin', name: 'Clean Up', price: 599, gender: 'women', variable: 'no' },
  ])

  const notes = workbook.addWorksheet('How to fill this in')
  notes.columns = [{ width: 100 }]
  notes.addRows([
    ['Fill in the Menu sheet. One service per row. Delete the four example rows.'],
    [''],
    ['Category    Group the service belongs to. Reuse the same spelling to keep them together.'],
    ['Service     What the customer sees on the bill.'],
    ['Price       Numbers only. 169, not Rs 169 and not 169.00/-'],
    ['For         men, women, or unisex. Leave blank and it is treated as unisex.'],
    ['Starting at yes if the price is a minimum and the final amount depends on hair length.'],
    ['            no, or blank, for a fixed price.'],
    [''],
    ['GST is applied at 18% by default and is not shown on the bill in this version.'],
    ['Membership benefits are set afterwards, on the Services page, once everything is in.'],
    [''],
    ['Nothing is saved until you review the list on screen and press Confirm.'],
  ])

  return Buffer.from(await workbook.xlsx.writeBuffer())
}

/** Money, as a string, from whatever a person actually typed. */
function readPrice(raw: unknown): { price: string; warning?: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { price: '', warning: 'No price' }
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return { price: '', warning: 'Price is not a number' }
    return { price: raw.toFixed(2) }
  }

  /*
   * Strip everything a person might type around a number: Rs, ₹, commas,
   * trailing /-, spaces. What is left has to be a plain decimal.
   */
  const cleaned = String(raw)
    .replace(/[₹]/g, '')
    .replace(/\brs\.?\b/gi, '')
    .replace(/,/g, '')
    .replace(/\/-\s*$/, '')
    .trim()

  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    return { price: '', warning: `Could not read the price "${String(raw)}"` }
  }
  return { price: Number(cleaned).toFixed(2) }
}

function readGender(raw: unknown): DraftService['gender'] {
  const value = String(raw ?? '').trim().toLowerCase()
  if (value.startsWith('m')) return 'male'
  if (value.startsWith('w') || value.startsWith('f')) return 'female'
  return 'unisex'
}

function readYesNo(raw: unknown): boolean {
  const value = String(raw ?? '').trim().toLowerCase()
  return value === 'yes' || value === 'y' || value === 'true'
}

/**
 * Reads an uploaded spreadsheet into a draft.
 *
 * EXACT. No model, no inference beyond tidying what a person typed into a cell.
 * This is the path to use when the prices have to be right first time.
 */
export async function parseWorkbook(bytes: Buffer): Promise<MenuDraft> {
  const workbook = new ExcelJS.Workbook()
  try {
    await workbook.xlsx.load(bytes as unknown as ArrayBuffer)
  } catch {
    throw new AppError(
      'VALIDATION_FAILED',
      'That file could not be read as a spreadsheet. Use the template, saved as .xlsx.',
    )
  }

  // The first worksheet, whatever it is called - people rename tabs.
  const sheet = workbook.worksheets.find((w) => w.rowCount > 1) ?? workbook.worksheets[0]
  if (!sheet) {
    throw new AppError('VALIDATION_FAILED', 'That spreadsheet has no sheets in it.')
  }

  const rows: DraftService[] = []
  const issues: string[] = []
  let skippedBlank = 0

  sheet.eachRow((row, index) => {
    if (index === 1) return // header

    const category = String(row.getCell(1).value ?? '').trim()
    const name = String(row.getCell(2).value ?? '').trim()

    if (!category && !name) {
      skippedBlank += 1
      return
    }

    const { price, warning } = readPrice(row.getCell(3).value)
    const problems = [warning]
    if (!category) problems.push('No category')
    if (!name) problems.push('No service name')

    rows.push({
      category: category || 'Uncategorised',
      name,
      price,
      gender: readGender(row.getCell(4).value),
      isPriceVariable: readYesNo(row.getCell(5).value),
      warning: problems.filter(Boolean).join('. ') || undefined,
    })
  })

  if (rows.length === 0) {
    throw new AppError(
      'VALIDATION_FAILED',
      'No services were found in that file. Check that the first sheet has one service per row.',
    )
  }
  if (skippedBlank > 0) {
    issues.push(`${skippedBlank} blank row${skippedBlank === 1 ? '' : 's'} ignored.`)
  }

  return withDuplicateWarnings({ rows, issues })
}

/**
 * Flags services that appear twice in the same category.
 *
 * A duplicate is almost always a copy-paste mistake in the spreadsheet, and it
 * would otherwise become two identical rows on the billing screen with no way
 * to tell them apart.
 */
export function withDuplicateWarnings(draft: MenuDraft): MenuDraft {
  const seen = new Map<string, number>()

  for (const row of draft.rows) {
    const key = `${row.category.toLowerCase()}|${row.name.toLowerCase()}`
    const count = (seen.get(key) ?? 0) + 1
    seen.set(key, count)
    if (count > 1 && row.name) {
      row.warning = [row.warning, 'Appears more than once'].filter(Boolean).join('. ')
    }
  }

  return draft
}

/** What the review screen must refuse to commit. */
export function blockingProblems(rows: DraftService[]): string[] {
  const problems: string[] = []
  const missingName = rows.filter((r) => !r.name.trim()).length
  const missingPrice = rows.filter((r) => !r.price).length

  if (missingName > 0) {
    problems.push(`${missingName} row${missingName === 1 ? ' has' : 's have'} no service name.`)
  }
  if (missingPrice > 0) {
    problems.push(`${missingPrice} row${missingPrice === 1 ? ' has' : 's have'} no price.`)
  }
  return problems
}
