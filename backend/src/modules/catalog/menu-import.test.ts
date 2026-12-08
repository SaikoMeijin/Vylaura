import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  blockingProblems, buildTemplate, parseWorkbook, withDuplicateWarnings,
} from './menu-import.js'

/**
 * READING A SALON'S PRICE LIST.
 *
 * The spreadsheet path is the EXACT one: no model, no inference beyond tidying
 * what somebody typed into a cell. These tests are about the tidying, because
 * that is where a wrong price would come from.
 *
 * The failure that matters is not a crash. It is a price read as a plausible
 * wrong number, which produces a catalogue that looks right and overcharges
 * every customer until somebody notices. So every ambiguous cell must end up
 * either exactly right or visibly blank - never quietly guessed.
 */

/** Builds a spreadsheet in memory, the way an owner's file would arrive. */
async function sheetFrom(rows: (string | number)[][]): Promise<Buffer> {
  const ExcelJS = (await import('exceljs')).default
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Menu')
  sheet.addRow(['Category', 'Service', 'Price', 'For', 'Starting at?'])
  for (const row of rows) sheet.addRow(row)
  return Buffer.from(await workbook.xlsx.writeBuffer())
}

test('the template downloads and can be read back', async () => {
  const bytes = await buildTemplate()
  assert.ok(bytes.byteLength > 0, 'the template is empty')

  // It must survive its own parser, or an owner who fills it in and uploads it
  // straight back gets an error on the happy path.
  const draft = await parseWorkbook(bytes)
  assert.ok(draft.rows.length >= 4, 'the example rows did not come back')
  assert.equal(draft.rows[0]?.name, 'Any Hair Cut')
  assert.equal(draft.rows[0]?.price, '169.00')
})

test('prices are read exactly, however they were typed', async () => {
  const bytes = await sheetFrom([
    ['Haircut', 'Plain number', 169, 'unisex', 'no'],
    ['Haircut', 'With rupee word', 'Rs 250', 'unisex', 'no'],
    ['Haircut', 'With symbol', '₹ 300', 'unisex', 'no'],
    ['Haircut', 'With comma', '2,499', 'women', 'yes'],
    ['Haircut', 'With trailing slash', '499/-', 'men', 'no'],
    ['Haircut', 'With paise', '99.50', 'unisex', 'no'],
  ])

  const draft = await parseWorkbook(bytes)
  const price = (name: string) => draft.rows.find((r) => r.name === name)?.price

  assert.equal(price('Plain number'), '169.00')
  assert.equal(price('With rupee word'), '250.00')
  assert.equal(price('With symbol'), '300.00')
  assert.equal(price('With comma'), '2499.00')
  assert.equal(price('With trailing slash'), '499.00')
  assert.equal(price('With paise'), '99.50')

  // None of those should have been flagged.
  assert.equal(draft.rows.filter((r) => r.warning).length, 0)
})

test('an unreadable price is left BLANK and flagged, never guessed', async () => {
  /*
   * The important one. "on request" must not become 0, and "1500-3000" must not
   * silently become one of them. A blank cell in the review table is obvious; a
   * confident wrong number is not.
   */
  const bytes = await sheetFrom([
    ['Haircut', 'Price on request', 'on request', 'unisex', 'no'],
    ['Haircut', 'A range', '1500-3000', 'women', 'no'],
    ['Haircut', 'Nothing at all', '', 'unisex', 'no'],
  ])

  const draft = await parseWorkbook(bytes)
  for (const row of draft.rows) {
    assert.equal(row.price, '', `"${row.name}" was given a price it did not have`)
    assert.ok(row.warning, `"${row.name}" was not flagged`)
  }

  // And the review screen must refuse to commit them.
  const problems = blockingProblems(draft.rows)
  assert.ok(problems.some((p) => p.includes('no price')), 'missing prices are not blocking')
})

test('gender is read from whatever a person wrote', async () => {
  const bytes = await sheetFrom([
    ['A', 'Men', 100, 'Men', 'no'],
    ['A', 'Male', 100, 'male', 'no'],
    ['A', 'Women', 100, 'Women', 'no'],
    ['A', 'Ladies', 100, 'female', 'no'],
    ['A', 'Blank', 100, '', 'no'],
  ])

  const draft = await parseWorkbook(bytes)
  const gender = (name: string) => draft.rows.find((r) => r.name === name)?.gender

  assert.equal(gender('Men'), 'male')
  assert.equal(gender('Male'), 'male')
  assert.equal(gender('Women'), 'female')
  assert.equal(gender('Ladies'), 'female')
  // Unisex is the safe default: it shows the service to everyone rather than
  // hiding it from half the customers.
  assert.equal(gender('Blank'), 'unisex')
})

test('"starting at" is only true when it says so', async () => {
  const bytes = await sheetFrom([
    ['A', 'Fixed', 100, 'unisex', 'no'],
    ['A', 'Blank', 100, 'unisex', ''],
    ['A', 'Yes', 100, 'unisex', 'yes'],
    ['A', 'Y', 100, 'unisex', 'Y'],
  ])

  const draft = await parseWorkbook(bytes)
  const variable = (name: string) => draft.rows.find((r) => r.name === name)?.isPriceVariable

  assert.equal(variable('Fixed'), false)
  assert.equal(variable('Blank'), false)
  assert.equal(variable('Yes'), true)
  assert.equal(variable('Y'), true)
})

test('blank rows are ignored rather than imported as empty services', async () => {
  const bytes = await sheetFrom([
    ['Haircut', 'Real one', 100, 'unisex', 'no'],
    ['', '', '', '', ''],
    ['', '', '', '', ''],
  ])

  const draft = await parseWorkbook(bytes)
  assert.equal(draft.rows.length, 1)
  assert.ok(draft.issues.some((i) => i.includes('blank')), 'the skipped rows were not mentioned')
})

test('a duplicate service is flagged', () => {
  // Almost always a copy-paste slip, and it would otherwise become two
  // identical lines on the billing screen with no way to tell them apart.
  const draft = withDuplicateWarnings({
    rows: [
      { category: 'Haircut', name: 'Any Hair Cut', price: '169.00', gender: 'unisex', isPriceVariable: false },
      { category: 'haircut', name: 'any hair cut', price: '199.00', gender: 'unisex', isPriceVariable: false },
      { category: 'Colour', name: 'Global Colour', price: '1499.00', gender: 'unisex', isPriceVariable: true },
    ],
    issues: [],
  })

  assert.ok(draft.rows[1]?.warning?.includes('more than once'), 'the duplicate was not flagged')
  assert.equal(draft.rows[2]?.warning, undefined, 'a unique service was flagged')
})

test('a file that is not a spreadsheet is refused clearly', async () => {
  await assert.rejects(
    () => parseWorkbook(Buffer.from('this is a text file, not a workbook')),
    (err: Error) => err.message.includes('could not be read as a spreadsheet'),
  )
})

test('a spreadsheet with no services is refused', async () => {
  const bytes = await sheetFrom([])
  await assert.rejects(
    () => parseWorkbook(bytes),
    (err: Error) => err.message.includes('No services were found'),
  )
})

test('a row with no name blocks the commit', () => {
  const problems = blockingProblems([
    { category: 'A', name: '', price: '100.00', gender: 'unisex', isPriceVariable: false },
  ])
  assert.ok(problems.some((p) => p.includes('no service name')))
})
