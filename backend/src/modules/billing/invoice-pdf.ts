import PDFDocument from 'pdfkit'
import { fromPaise, toPaise } from '../../lib/money.js'

/**
 * Renders one invoice as a PDF, streamed straight to the response.
 *
 * Deliberately generated on demand rather than stored: a salon bill is one
 * page, regenerating costs nothing, and there is no cache to go stale or
 * orphaned file to clean up.
 *
 * This is the ONE artefact the customer keeps and the one thing that goes out
 * over WhatsApp, so it is laid out as a receipt someone would be happy to
 * receive rather than a table dump: a branded header, the bill in a clear
 * grid, and the money in a panel that draws the eye to the total.
 *
 * NOTE for WhatsApp (Module 8): the customer receiving a bill is not logged
 * in, so that flow will need a signed Supabase Storage URL or a tokenised
 * public view. This endpoint is authenticated and is for staff use.
 */

export type InvoicePdfData = {
  invoiceNumber: string
  createdAt: Date
  status: 'completed' | 'voided'
  branch: { name: string; code: string; address?: string | null; phone?: string | null }
  franchiseName: string
  customer: { name: string; phone: string } | null
  lines: {
    name: string
    quantity: number
    unitPrice: string
    /** Covered by a membership benefit. Printed so the bill explains itself. */
    benefitAmount?: string
    lineTotal: string
    /** A tip handed to this line's stylist. NOT part of lineTotal. */
    tipAmount?: string
    staffName?: string | null
  }[]
  subtotal: string
  discountBreakdown: { applied: { name: string; percentOff: string; amount: string }[] }
  discountAmount: string
  totalAmount: string
  paymentMethod: 'cash' | 'upi' | 'card'
  /** Set only when the bill was tendered more than one way. */
  paymentSplit?: { cash: string; upi: string; card: string } | null
  googleReviewUrl?: string | null
  /** Pre-fetched image bytes. Fetching inside the renderer would make one
   *  slow logo host stall every bill. */
  logo?: Buffer | null
}

const GOLD = '#B8860B'
const GOLD_SOFT = '#F5EDDA'
const INK = '#1A1A1A'
const MUTED = '#7A7468'
const HAIRLINE = '#E6E1D7'
const PANEL = '#FBF9F5'
const GREEN = '#1F6B4A'
const RED = '#B23A2F'

const rupees = (amount: string) => `Rs ${amount}`

/** Grouped Indian-style, so a five-figure bill is readable at a glance. */
const inr = (amount: string) =>
  `Rs ${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(amount))}`

export function renderInvoicePdf(data: InvoicePdfData): PDFKit.PDFDocument {
  // A5-ish portrait suits a salon counter printer better than full A4.
  const doc = new PDFDocument({ size: [420, 640], margin: 0 })
  const left = 34
  const right = 386
  const width = right - left

  const rule = (y: number, colour = HAIRLINE, thickness = 0.6) => {
    doc.moveTo(left, y).lineTo(right, y)
      .strokeColor(colour).lineWidth(thickness).stroke()
  }

  // ---- header band --------------------------------------------------------
  doc.rect(0, 0, 420, 6).fill(GOLD)

  let y = 30

  if (data.logo) {
    try {
      // Centred and height-capped so a tall logo cannot push the bill onto a
      // second page.
      doc.image(data.logo, left + width / 2 - 26, y, { fit: [52, 38] })
      y += 46
    } catch {
      // A corrupt or unsupported image must never cost the customer their bill.
    }
  }

  /* Times-Bold, matching the report masthead. PDFKit's built-in serif is the
     nearest thing to the app's display face, and it reads as a letterhead
     rather than as a receipt printed from a till. */
  doc.fillColor(GOLD).font('Times-Bold').fontSize(25)
    .text(data.franchiseName.toUpperCase(), left, y, {
      width, align: 'center', characterSpacing: 2.2,
    })
  y = doc.y + 3

  doc.fillColor(MUTED).font('Helvetica').fontSize(8.5)
    .text(`${data.branch.name}  ·  ${data.branch.code}`, left, y, {
      width, align: 'center', characterSpacing: 0.4,
    })
  y = doc.y + 1

  const contact = [data.branch.address, data.branch.phone].filter(Boolean).join('  ·  ')
  if (contact) {
    doc.fontSize(7.5).text(contact, left, y, { width, align: 'center' })
    y = doc.y
  }

  y += 12
  rule(y, GOLD, 1.2)
  y += 14

  // A voided bill must never be mistaken for a live one.
  if (data.status === 'voided') {
    doc.rect(left, y - 3, width, 22).fill('#FBEDEB')
    doc.fillColor(RED).font('Helvetica-Bold').fontSize(12)
      .text('VOIDED', left, y + 3, { width, align: 'center', characterSpacing: 2 })
    y += 30
  }

  // ---- meta panel ---------------------------------------------------------
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(6.6)
    .text('TAX INVOICE', left, y, { width, align: 'center', characterSpacing: 2.6 })
  y += 14

  const metaHeight = 52
  doc.rect(left, y, width, metaHeight).fill(PANEL)

  const label = (text: string, x: number, at: number) =>
    doc.fillColor(MUTED).font('Helvetica').fontSize(6.8)
      .text(text.toUpperCase(), x, at, { characterSpacing: 0.8 })

  const value = (text: string, x: number, at: number, w: number) =>
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(9).text(text, x, at, { width: w })

  const colA = left + 12
  const colB = left + width / 2 + 4
  const colW = width / 2 - 18

  label('Invoice', colA, y + 9)
  value(data.invoiceNumber, colA, y + 18, colW)

  label('Date', colA, y + 33)
  doc.fillColor(INK).font('Helvetica').fontSize(8.5).text(
    new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata',
    }).format(data.createdAt),
    colA, y + 41, { width: colW },
  )

  label('Billed to', colB, y + 9)
  if (data.customer) {
    value(data.customer.name, colB, y + 18, colW)
    doc.fillColor(MUTED).font('Helvetica').fontSize(8.5)
      .text(data.customer.phone, colB, y + 33, { width: colW })
  } else {
    doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(9)
      .text('Walk-in guest', colB, y + 18, { width: colW })
  }

  y += metaHeight + 20

  // ---- line items ---------------------------------------------------------
  const colQty = 244
  const colRate = 286
  const amtRight = right - 62

  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(6.8)
  doc.text('DESCRIPTION', left, y, { characterSpacing: 0.8 })
  doc.text('QTY', colQty, y, { width: 28, align: 'right', characterSpacing: 0.8 })
  doc.text('RATE', colRate, y, { width: 52, align: 'right', characterSpacing: 0.8 })
  doc.text('AMOUNT', amtRight, y, { width: 62, align: 'right', characterSpacing: 0.8 })

  y += 12
  rule(y)
  y += 9

  for (const line of data.lines) {
    doc.fillColor(INK).font('Helvetica').fontSize(9.5)
    const nameHeight = doc.heightOfString(line.name, { width: colQty - left - 10 })
    doc.text(line.name, left, y, { width: colQty - left - 10 })

    doc.fillColor(INK).font('Helvetica').fontSize(9.5)
    doc.text(String(line.quantity), colQty, y, { width: 28, align: 'right' })
    doc.text(line.unitPrice, colRate, y, { width: 52, align: 'right' })
    doc.font('Helvetica-Bold').text(line.lineTotal, amtRight, y, { width: 62, align: 'right' })

    let sub = y + nameHeight + 1

    if (line.staffName) {
      doc.fillColor(MUTED).font('Helvetica').fontSize(7.5)
        .text(`with ${line.staffName}`, left + 2, sub)
      sub = doc.y
    }
    // Without this the customer sees a Rs 999 cut totalling Rs 700 and no
    // reason why - the single most likely thing to be queried at the counter.
    if (line.benefitAmount && Number(line.benefitAmount) > 0) {
      doc.fillColor(GREEN).font('Helvetica-Oblique').fontSize(7.5)
        .text(`membership benefit  -${rupees(line.benefitAmount)}`, left + 2, sub)
      sub = doc.y
    }

    y = sub + 7
  }

  rule(y)
  y += 12

  // ---- totals -------------------------------------------------------------
  const benefitPaise = data.lines.reduce(
    (sum, l) => sum + toPaise(l.benefitAmount ?? '0'), 0,
  )
  const discountPaise = toPaise(data.discountAmount)
  const savedPaise = benefitPaise + discountPaise

  const totalsLeft = left + width / 2 - 20
  const totalsWidth = right - totalsLeft

  const totalRow = (
    text: string,
    amount: string,
    opts: { colour?: string; bold?: boolean } = {},
  ) => {
    doc.font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9)
      .fillColor(opts.colour ?? INK)
      .text(text, totalsLeft, y, { width: totalsWidth - 78, align: 'right' })
      .text(amount, right - 74, y, { width: 74, align: 'right' })
    y += 14
  }

  totalRow('Subtotal', inr(data.subtotal))

  // Allowances are shown apart from discounts, because they are a different
  // thing: the customer bought these.
  if (benefitPaise > 0) {
    totalRow('Membership benefits', `- ${inr(fromPaise(benefitPaise))}`, { colour: GREEN })
  }

  for (const d of data.discountBreakdown.applied) {
    /*
     * A rule worth nothing is not printed.
     *
     * A rule can apply and take zero - every discountable line already
     * carrying the service's own offer, or a bill of nothing but products.
     * The engine still reports it, because the receptionist who applied it
     * needs to see their click registered. The customer's copy does not: a
     * "Off Peak (15%)  - Rs 0.00" line reads as a discount that failed.
     */
    if (toPaise(d.amount) === 0) continue
    // The Royal bill benefit is a flat rupee amount, not a percentage - it
    // would otherwise print as "Royal Member Benefit (0%)".
    const name = Number(d.percentOff) > 0 ? `${d.name} (${Number(d.percentOff)}%)` : d.name
    totalRow(name, `- ${inr(d.amount)}`, { colour: GREEN })
  }

  // The total, on its own band so the eye lands on it.
  y += 3
  doc.rect(totalsLeft - 10, y - 5, totalsWidth + 10, 28).fill(GOLD_SOFT)
  doc.font('Helvetica-Bold').fontSize(10).fillColor(INK)
    .text('TOTAL', totalsLeft, y + 3, { width: totalsWidth - 78, align: 'right', characterSpacing: 1 })
  doc.font('Helvetica-Bold').fontSize(13).fillColor(GOLD)
    .text(inr(data.totalAmount), right - 90, y + 1, { width: 90, align: 'right' })
  y += 32

  const PAYMENT_LABEL = { cash: 'Cash', upi: 'UPI', card: 'Card' } as const

  /*
   * A split bill prints every part it was paid with, not just the biggest.
   *
   * This is the copy the customer keeps and the one they bring back when they
   * think they were charged twice. "Paid by Cash" on a bill they half paid by
   * UPI is the receipt failing at the only job it has.
   */
  /*
   * TIPS PRINT, BELOW THE TOTAL AND OUTSIDE IT.
   *
   * A tip is not something the salon charged, so it must never be inside
   * TOTAL - that would misstate the bill. But money the customer actually
   * handed over belongs on the copy they keep, so it prints as its own line
   * with the amount collected underneath. A bill with no tip is unchanged,
   * because the whole block is skipped.
   */
  const tipPaise = data.lines.reduce((sum, l) => sum + toPaise(l.tipAmount ?? '0'), 0)

  if (tipPaise > 0) {
    totalRow('Tip', inr(fromPaise(tipPaise)), { colour: MUTED })
    totalRow(
      'Amount collected',
      inr(fromPaise(toPaise(data.totalAmount) + tipPaise)),
      { bold: true },
    )
  }

  const splitParts = data.paymentSplit
    ? (['cash', 'upi', 'card'] as const)
        .filter((method) => toPaise(data.paymentSplit![method]) > 0)
        .map((method) => `${PAYMENT_LABEL[method]} ${inr(data.paymentSplit![method])}`)
    : []

  if (splitParts.length > 1) {
    totalRow('Paid by', splitParts.join('  +  '), { colour: MUTED })
  } else {
    totalRow('Paid by', PAYMENT_LABEL[data.paymentMethod], { colour: MUTED })
  }

  // ---- savings callout ----------------------------------------------------
  if (savedPaise > 0) {
    y += 6
    doc.rect(left, y, width, 22).fill('#F1F7F3')
    doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(9)
      .text(`You saved ${inr(fromPaise(savedPaise))} on this visit`, left, y + 7, {
        width, align: 'center',
      })
    y += 32
  } else {
    y += 10
  }

  // ---- footer -------------------------------------------------------------
  rule(y)
  y += 14

  doc.fillColor(INK).font('Helvetica-Bold').fontSize(10)
    .text('Thank you for visiting', left, y, { width, align: 'center', characterSpacing: 0.5 })
  y = doc.y + 5

  if (data.googleReviewUrl) {
    doc.fillColor(MUTED).font('Helvetica').fontSize(7.5)
      .text('We would love your feedback', left, y, { width, align: 'center' })
    y = doc.y + 2
    doc.fillColor(GOLD).fontSize(7.5).text(data.googleReviewUrl, left, y, {
      width, align: 'center', link: data.googleReviewUrl, underline: true,
    })
    y = doc.y
  }

  // Prices are GST-inclusive by design - no tax breakup is shown in v1, but
  // gst_rate is stored on every line so a compliant tax invoice is a display
  // change later, not a data migration.
  y += 8
  doc.fillColor(MUTED).font('Helvetica').fontSize(6.8)
    .text('All prices are inclusive of taxes.', left, y, { width, align: 'center' })

  doc.end()
  return doc
}

/** Guards against a rounding drift ever reaching a customer's hands. */
/**
 * Never hand a customer a bill whose lines do not add up to its total.
 *
 * TIPS ARE DELIBERATELY NOT IN THIS SUM. They are not part of the total, so
 * including them here would make every tipped bill fail the check that exists
 * to catch a genuinely broken one.
 */
export function assertPdfTotalsAgree(data: InvoicePdfData) {
  const lines = data.lines.reduce((sum, l) => sum + toPaise(l.lineTotal), 0)
  const expected = fromPaise(lines)
  if (expected !== data.totalAmount) {
    throw new Error(
      `Invoice ${data.invoiceNumber}: lines sum to ${expected} but total is ${data.totalAmount}`,
    )
  }
}
