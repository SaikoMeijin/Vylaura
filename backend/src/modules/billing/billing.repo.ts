import { and, desc, eq, gte, ilike, inArray, isNull, lt, or, sql, count } from 'drizzle-orm'
import { db } from '../../db/client.js'
import {
  appUser, branch, customer, discountRule, franchise, inventoryItem, inventoryTransaction,
  invoice, invoiceItem, membership, membershipPlan, membershipRedemption, product,
  service, serviceCombo, serviceComboItem, staff,
} from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import { AppError } from '../../lib/errors.js'
import type { StoredRule } from './rules.js'
import type { DiscountBreakdown, PaymentSplit } from '../../db/schema/billing.js'
import type { BenefitUse, MembershipContext } from './pricing.js'

/**
 * EVERY function here takes ctx first and filters on ctx.franchiseId (and
 * branchId where the row is branch-scoped). RLS does not protect this backend -
 * these WHERE clauses are the isolation guarantee. See CLAUDE.md.
 */

/**
 * A service is either franchise-wide (branchId null) or exclusive to one
 * branch. Without the branch predicate, Branch A could bill a service that only
 * exists at Branch B - a cross-tenant leak through the price list.
 */
export async function loadServices(ctx: Ctx, branchId: string, ids: string[]) {
  if (ids.length === 0) return []
  return db
    .select({
      id: service.id, name: service.name,
      price: service.price, gstRate: service.gstRate,
      isPriceVariable: service.isPriceVariable,
      /** The service's own standing offer. "0.00" on almost every service. */
      discountPercent: service.discountPercent,
      // Which membership benefit, if any, may be spent on this service.
      isBasicHaircut: service.isBasicHaircut,
      inStandardPool: service.inStandardPool,
      inPremiumPool: service.inPremiumPool,
    })
    .from(service)
    .where(and(
      inArray(service.id, ids),
      eq(service.franchiseId, ctx.franchiseId),
      or(isNull(service.branchId), eq(service.branchId, branchId)),
      eq(service.isActive, true),
      isNull(service.deletedAt),
    ))
}

export async function loadProducts(ctx: Ctx, ids: string[]) {
  if (ids.length === 0) return []
  return db
    .select({
      id: product.id, name: product.name,
      price: product.sellingPrice, gstRate: product.gstRate,
    })
    .from(product)
    .where(and(
      inArray(product.id, ids),
      eq(product.franchiseId, ctx.franchiseId),
      eq(product.isActive, true),
      isNull(product.deletedAt),
    ))
}

/** Combos with their member services, in one round trip. Branch-scoped, as above. */
export async function loadCombos(ctx: Ctx, branchId: string, ids: string[]) {
  if (ids.length === 0) return []

  const rows = await db
    .select({
      comboId: serviceCombo.id,
      comboName: serviceCombo.name,
      comboPrice: serviceCombo.comboPrice,
      serviceId: service.id,
      serviceName: service.name,
      servicePrice: service.price,
      serviceGst: service.gstRate,
      quantity: serviceComboItem.quantity,
    })
    .from(serviceCombo)
    .innerJoin(serviceComboItem, eq(serviceComboItem.comboId, serviceCombo.id))
    .innerJoin(service, eq(service.id, serviceComboItem.serviceId))
    .where(and(
      inArray(serviceCombo.id, ids),
      eq(serviceCombo.franchiseId, ctx.franchiseId),
      or(isNull(serviceCombo.branchId), eq(serviceCombo.branchId, branchId)),
      eq(serviceCombo.isActive, true),
      isNull(serviceCombo.deletedAt),
    ))

  const byCombo = new Map<string, {
    id: string; name: string; comboPrice: string
    services: { serviceId: string; name: string; listPrice: string; quantity: number; gstRate: string }[]
  }>()

  for (const r of rows) {
    let entry = byCombo.get(r.comboId)
    if (!entry) {
      entry = { id: r.comboId, name: r.comboName, comboPrice: r.comboPrice, services: [] }
      byCombo.set(r.comboId, entry)
    }
    entry.services.push({
      serviceId: r.serviceId, name: r.serviceName,
      listPrice: r.servicePrice, quantity: r.quantity, gstRate: r.serviceGst,
    })
  }

  return [...byCombo.values()]
}

/** Franchise-wide rules plus this branch's own. Time filtering happens in JS. */
export async function loadDiscountRules(ctx: Ctx, branchId: string): Promise<StoredRule[]> {
  const rows = await db
    .select()
    .from(discountRule)
    .where(and(
      eq(discountRule.franchiseId, ctx.franchiseId),
      or(isNull(discountRule.branchId), eq(discountRule.branchId, branchId)),
      eq(discountRule.isActive, true),
      isNull(discountRule.deletedAt),
    ))

  return rows.map((r) => ({
    id: r.id, name: r.name, type: r.type, percentOff: r.percentOff,
    daysOfWeek: r.daysOfWeek, startTime: r.startTime, endTime: r.endTime,
    startsOn: r.startsOn, endsOn: r.endsOn, isActive: r.isActive,
  }))
}

/**
 * Everything the pricing engine needs to spend this customer's benefits.
 *
 * Allowances and remaining counters are read live, so a bill can never hand
 * out a benefit that a previous bill already consumed. The redeemed service
 * ids come back too - "the same benefit cannot be selected twice" is a lookup,
 * not an assumption.
 */
export async function loadActiveMembership(
  ctx: Ctx,
  customerId: string,
): Promise<MembershipContext | null> {
  const rows = await db
    .select({
      membershipId: membership.id,
      planName: membershipPlan.name,
      tier: membershipPlan.tier,
      haircutsRemaining: membership.haircutsRemaining,
      standardPicksRemaining: membership.standardPicksRemaining,
      premiumPicksRemaining: membership.premiumPicksRemaining,
      haircutAllowance: membershipPlan.haircutAllowance,
      standardAllowance: membershipPlan.standardAllowance,
      premiumAllowance: membershipPlan.premiumAllowance,
      billDiscountAmount: membershipPlan.billDiscountAmount,
      billDiscountMinTotal: membershipPlan.billDiscountMinTotal,
      billDiscountUsed: membership.billDiscountUsed,
      discountPercent: membershipPlan.discountPercent,
    })
    .from(membership)
    .innerJoin(membershipPlan, eq(membershipPlan.id, membership.planId))
    .innerJoin(customer, eq(customer.id, membership.customerId))
    .where(and(
      eq(membership.customerId, customerId),
      eq(customer.franchiseId, ctx.franchiseId),
      eq(membership.status, 'active'),
      gte(membership.endDate, sql`current_date`),
    ))
    .limit(1)

  const found = rows[0]
  if (!found) return null

  // Only pool picks are one-per-service. Free haircuts are not - a Gold
  // member's two cuts may well be the same cut on two visits.
  const spent = await db
    .select({ serviceId: membershipRedemption.serviceId })
    .from(membershipRedemption)
    .where(and(
      eq(membershipRedemption.membershipId, found.membershipId),
      inArray(membershipRedemption.kind, ['standard', 'premium']),
    ))

  return {
    ...found,
    redeemedServiceIds: spent
      .map((r) => r.serviceId)
      .filter((id): id is string => id !== null),
  }
}

/** Plans a receptionist may sell on this bill. */
export async function loadMembershipPlans(ctx: Ctx, ids: string[]) {
  if (ids.length === 0) return []
  return db
    .select({
      id: membershipPlan.id,
      name: membershipPlan.name,
      tier: membershipPlan.tier,
      price: membershipPlan.price,
      durationDays: membershipPlan.durationDays,
      freeHaircuts: membershipPlan.freeHaircuts,
      standardPicks: membershipPlan.standardPicks,
      premiumPicks: membershipPlan.premiumPicks,
      // Needed to price the benefits on the very bill that sells the plan.
      haircutAllowance: membershipPlan.haircutAllowance,
      standardAllowance: membershipPlan.standardAllowance,
      premiumAllowance: membershipPlan.premiumAllowance,
      billDiscountAmount: membershipPlan.billDiscountAmount,
      billDiscountMinTotal: membershipPlan.billDiscountMinTotal,
      discountPercent: membershipPlan.discountPercent,
    })
    .from(membershipPlan)
    .where(and(
      inArray(membershipPlan.id, ids),
      eq(membershipPlan.franchiseId, ctx.franchiseId),
      eq(membershipPlan.isActive, true),
      isNull(membershipPlan.deletedAt),
    ))
}

/** True if this customer already holds a live membership. */
export async function hasActiveMembership(ctx: Ctx, customerId: string) {
  const rows = await db
    .select({ id: membership.id })
    .from(membership)
    .innerJoin(customer, eq(customer.id, membership.customerId))
    .where(and(
      eq(membership.customerId, customerId),
      eq(customer.franchiseId, ctx.franchiseId),
      eq(membership.status, 'active'),
      gte(membership.endDate, sql`current_date`),
    ))
    .limit(1)
  return rows.length > 0
}

export async function loadCommissionRates(ctx: Ctx, staffIds: string[]) {
  if (staffIds.length === 0) return {}
  const rows = await db
    .select({ id: staff.id, rate: staff.commissionRate })
    .from(staff)
    .where(and(
      inArray(staff.id, staffIds),
      eq(staff.franchiseId, ctx.franchiseId),
      eq(staff.isActive, true),
      isNull(staff.deletedAt),
    ))

  return Object.fromEntries(rows.map((r) => [r.id, r.rate]))
}

export async function findByIdempotencyKey(ctx: Ctx, branchId: string, key: string) {
  const rows = await db
    .select()
    .from(invoice)
    .where(and(
      eq(invoice.franchiseId, ctx.franchiseId),
      eq(invoice.branchId, branchId),
      eq(invoice.idempotencyKey, key),
    ))
    .limit(1)

  return rows[0] ?? null
}

export type NewInvoiceLine = {
  type: 'service' | 'product' | 'membership'
  serviceId: string | null
  productId: string | null
  comboId: string | null
  membershipPlanId: string | null
  name: string
  staffId: string | null
  quantity: number
  unitPrice: string
  benefitAmount: string
  discountAmount: string
  lineTotal: string
  gstRate: string
  commissionAmount: string
  /** Not part of the bill. See invoiceItem.tipAmount. */
  tipAmount: string
}

/** A plan sold on this bill, ready to become a membership. */
export type NewMembershipSale = {
  planId: string
  startDate: string
  endDate: string
  freeHaircuts: number
  standardPicks: number
  premiumPicks: number
}

/**
 * The whole bill in ONE transaction: invoice number, invoice, lines, stock
 * deduction, stock ledger, customer counters.
 *
 * If any step throws, nothing lands - no half-written bill with stock already
 * deducted. next_invoice_number() takes a row lock on the branch, so two
 * receptionists billing at the same instant serialise instead of colliding.
 */
export async function createInvoice(ctx: Ctx, input: {
  branchId: string
  customerId: string | null
  paymentMethod: 'cash' | 'upi' | 'card'
  /** Null unless the customer paid part one way and part another. */
  paymentSplit: PaymentSplit | null
  /**
   * When the salon served the customer. `new Date()` for a bill rung up at the
   * counter, the entered date and time for a missed one - and it is what lands
   * in createdAt, because every report, filter and rollup orders by that.
   */
  billedAt: Date
  /** When a MISSED bill was keyed in. Null on a bill rung up as it happened. */
  enteredAt: Date | null
  subtotal: string
  discountAmount: string
  totalAmount: string
  discountBreakdown: DiscountBreakdown
  idempotencyKey: string
  lines: NewInvoiceLine[]
  /** Benefits this bill spends, and the membership they come out of. */
  membershipId: string | null
  benefitsUsed: BenefitUse[]
  /** Royal's Rs 300, if this bill consumed it. */
  billDiscountUsed: string | null
  /**
   * True when the benefits spent here come from a plan being sold on this same
   * bill, rather than from a membership the customer already held.
   */
  benefitsFromSale: boolean
  /** Plans bought on this bill, which become memberships once it commits. */
  membershipSales: NewMembershipSale[]
}) {
  const billedAtIso = input.billedAt.toISOString()

  return db.transaction(async (tx) => {
    const [numRow] = await tx.execute<{ num: string }>(
      sql`select next_invoice_number(${input.branchId}::uuid) as num`,
    )
    const invoiceNumber = numRow!.num

    const [created] = await tx
      .insert(invoice)
      .values({
        franchiseId: ctx.franchiseId,
        branchId: input.branchId,
        customerId: input.customerId,
        invoiceNumber,
        createdBy: ctx.userId,
        subtotal: input.subtotal,
        discountAmount: input.discountAmount,
        totalAmount: input.totalAmount,
        paymentMethod: input.paymentMethod,
        paymentSplit: input.paymentSplit,
        discountBreakdown: input.discountBreakdown,
        idempotencyKey: input.idempotencyKey,
        // Written explicitly rather than left to the column default, so a
        // missed bill lands in the day it actually happened.
        createdAt: input.billedAt,
        enteredAt: input.enteredAt,
      })
      .returning()

    // `returning` preserves the order of the values, which is what lets a
    // benefit recorded against line N find the row it actually belongs to.
    const insertedItems = await tx.insert(invoiceItem).values(
      input.lines.map((l) => ({
        invoiceId: created!.id,
        itemType: l.type,
        serviceId: l.serviceId,
        productId: l.productId,
        // Set on lines that came from expanding a combo, so reports can tell
        // "sold inside the Groom Package" from "sold on its own".
        comboId: l.comboId,
        membershipPlanId: l.membershipPlanId,
        name: l.name,
        staffId: l.staffId,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        benefitAmount: l.benefitAmount,
        discountAmount: l.discountAmount,
        lineTotal: l.lineTotal,
        gstRate: l.gstRate,
        commissionAmount: l.commissionAmount,
        tipAmount: l.tipAmount,
      })),
    ).returning({ id: invoiceItem.id })

    /**
     * A plan sold on this bill becomes a live membership, with its benefit
     * counters copied from the plan.
     *
     * Created BEFORE the redemptions below, because the benefits on this very
     * bill may belong to it - somebody joining and taking their free haircut
     * in the same visit should not need two bills.
     *
     * Copied rather than read live so editing a plan later never changes what
     * an existing member was sold. Requires a named customer - an anonymous
     * walk-in has no one to attach a membership to.
     */
    let soldMembershipId: string | null = null
    for (const sale of input.membershipSales) {
      if (!input.customerId) continue
      const [created2] = await tx.insert(membership).values({
        customerId: input.customerId,
        planId: sale.planId,
        branchId: input.branchId,
        invoiceId: created!.id,
        status: 'active',
        startDate: sale.startDate,
        endDate: sale.endDate,
        haircutsRemaining: sale.freeHaircuts,
        standardPicksRemaining: sale.standardPicks,
        premiumPicksRemaining: sale.premiumPicks,
      }).returning({ id: membership.id })
      soldMembershipId = created2!.id
    }

    /** Whose benefits this bill spent: an existing membership, or the new one. */
    const benefitMembershipId = input.benefitsFromSale
      ? soldMembershipId
      : input.membershipId

    /**
     * Membership benefits: ledger row per redemption, then the counters.
     *
     * Both inside the invoice transaction. A benefit handed to a customer on a
     * bill that then rolled back would be given away twice, and a counter
     * decremented without a ledger row could never be reversed by a void.
     */
    if (benefitMembershipId && input.benefitsUsed.length > 0) {
      await tx.insert(membershipRedemption).values(
        input.benefitsUsed.map((b) => ({
          membershipId: benefitMembershipId,
          invoiceId: created!.id,
          invoiceItemId: insertedItems[b.lineIndex]?.id ?? null,
          kind: b.kind,
          serviceId: b.serviceId,
          amount: b.amount,
        })),
      )

      const spent = (kind: BenefitUse['kind']) =>
        input.benefitsUsed.filter((b) => b.kind === kind).length

      await tx
        .update(membership)
        .set({
          haircutsRemaining: sql`${membership.haircutsRemaining} - ${spent('haircut')}`,
          standardPicksRemaining: sql`${membership.standardPicksRemaining} - ${spent('standard')}`,
          premiumPicksRemaining: sql`${membership.premiumPicksRemaining} - ${spent('premium')}`,
          updatedAt: new Date(),
        })
        .where(eq(membership.id, benefitMembershipId))
    }

    // Royal's one-time bill discount, recorded the same way so a void can
    // hand it back.
    if (benefitMembershipId && input.billDiscountUsed) {
      await tx.insert(membershipRedemption).values({
        membershipId: benefitMembershipId,
        invoiceId: created!.id,
        invoiceItemId: null,
        kind: 'bill_discount',
        serviceId: null,
        amount: input.billDiscountUsed,
      })
      await tx
        .update(membership)
        .set({ billDiscountUsed: true, updatedAt: new Date() })
        .where(eq(membership.id, benefitMembershipId))
    }

    // Stock: check and deduct atomically. The `gte` in the WHERE means a
    // concurrent sale cannot push stock negative - if the row does not match,
    // nothing was updated and we raise.
    const productLines = input.lines.filter((l) => l.productId)
    for (const line of productLines) {
      const updated = await tx
        .update(inventoryItem)
        .set({ currentStock: sql`${inventoryItem.currentStock} - ${line.quantity}` })
        .where(and(
          eq(inventoryItem.branchId, input.branchId),
          eq(inventoryItem.productId, line.productId!),
          gte(inventoryItem.currentStock, line.quantity),
        ))
        .returning({ id: inventoryItem.id })

      if (updated.length === 0) {
        throw new AppError(
          'INSUFFICIENT_STOCK',
          `Not enough ${line.name} in stock.`,
          { productId: line.productId, requested: line.quantity },
        )
      }

      await tx.insert(inventoryTransaction).values({
        inventoryItemId: updated[0]!.id,
        type: 'sale',
        quantity: line.quantity,
        referenceId: created!.id,
        performedBy: ctx.userId,
      })
    }

    // Customer counters. Denormalised on purpose - segmentation reads them
    // constantly - but only ever written inside this transaction.
    if (input.customerId) {
      await tx
        .update(customer)
        .set({
          totalVisits: sql`${customer.totalVisits} + 1`,
          totalSpent: sql`${customer.totalSpent} + ${input.totalAmount}`,
          /*
           * GREATEST and LEAST, not assignment.
           *
           * A missed bill entered today happened days ago, and writing it
           * straight into lastVisitAt would move somebody's last visit
           * BACKWARDS past visits they have made since - which is what
           * decides whether they read as lapsed and whether a win-back
           * campaign reaches them. Same in the other direction for the first
           * visit: a backdated bill may genuinely be the earliest one on
           * record, and it should say so.
           */
          /*
           * ISO STRING, not the Date.
           *
           * A bare `Date` interpolated into a sql`` template reaches
           * postgres.js with no inferred type and it tries to take the byte
           * length of the object - "The string argument must be of type
           * string". Drizzle only knows the type when the value is assigned
           * to a column, which is not what these expressions do. An explicit
           * string plus the cast is unambiguous at both ends.
           */
          lastVisitAt: sql`greatest(coalesce(${customer.lastVisitAt}, ${billedAtIso}::timestamptz), ${billedAtIso}::timestamptz)`,
          firstVisitAt: sql`least(coalesce(${customer.firstVisitAt}, ${billedAtIso}::timestamptz), ${billedAtIso}::timestamptz)`,
          isActive: true,
          updatedAt: new Date(),
        })
        .where(and(
          eq(customer.id, input.customerId),
          eq(customer.franchiseId, ctx.franchiseId),
        ))
    }

    return created!
  })
}

export async function listInvoices(ctx: Ctx, filters: {
  branchId: string | null
  page: number
  pageSize: number
  from?: Date
  to?: Date
  paymentMethod?: 'cash' | 'upi' | 'card'
  status?: 'completed' | 'voided'
  search?: string
  staffId?: string
}) {
  const term = filters.search?.trim()

  const where = and(
    eq(invoice.franchiseId, ctx.franchiseId),
    filters.branchId ? eq(invoice.branchId, filters.branchId) : undefined,
    filters.from ? gte(invoice.createdAt, filters.from) : undefined,
    // Exclusive: `to` is the start of the day AFTER the one chosen.
    filters.to ? lt(invoice.createdAt, filters.to) : undefined,
    /*
     * Matches a SPLIT bill too.
     *
     * Filtering to "cash" and getting only the bills paid entirely in cash
     * would hide the notes taken on split bills from exactly the person
     * counting the till. A bill that took any cash at all is a cash bill for
     * this purpose, so it appears under both methods it used.
     */
    filters.paymentMethod
      ? or(
          eq(invoice.paymentMethod, filters.paymentMethod),
          sql`(${invoice.paymentSplit} ->> ${filters.paymentMethod})::numeric > 0`,
        )
      : undefined,
    filters.status ? eq(invoice.status, filters.status) : undefined,
    // Unreachable today - the route refuses Staff outright. Kept as a backstop
    // so that re-opening the endpoint cannot accidentally expose the whole
    // register.
    ctx.role === 'staff' ? eq(invoice.createdBy, ctx.userId) : undefined,
    // Finding one bill is the Invoices page's whole job.
    term
      ? or(
          ilike(invoice.invoiceNumber, `%${term}%`),
          ilike(customer.name, `%${term}%`),
          ilike(customer.phone, `%${term}%`),
        )
      : undefined,
    // Bills this person WORKED ON - the line carries the staff, not the
    // invoice header, so this has to be an EXISTS rather than a column match.
    filters.staffId
      ? sql`exists (
          select 1 from ${invoiceItem}
           where ${invoiceItem.invoiceId} = ${invoice.id}
             and ${invoiceItem.staffId} = ${filters.staffId}
        )`
      : undefined,
  )

  const [rows, totalRow] = await Promise.all([
    db
      .select({
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        customerName: customer.name,
        customerPhone: customer.phone,
        totalAmount: invoice.totalAmount,
        paymentMethod: invoice.paymentMethod,
        paymentSplit: invoice.paymentSplit,
        status: invoice.status,
        createdAt: invoice.createdAt,
        /** Non-null means the bill was entered after the fact. */
        enteredAt: invoice.enteredAt,
        branchCode: branch.code,
      })
      .from(invoice)
      .leftJoin(customer, eq(customer.id, invoice.customerId))
      .innerJoin(branch, eq(branch.id, invoice.branchId))
      .where(where)
      .orderBy(desc(invoice.createdAt))
      .limit(filters.pageSize)
      .offset((filters.page - 1) * filters.pageSize),
    db
      .select({ n: count() })
      .from(invoice)
      .leftJoin(customer, eq(customer.id, invoice.customerId))
      .where(where),
  ])

  return { rows, total: Number(totalRow[0]?.n ?? 0) }
}

/**
 * One invoice, with the names a screen actually needs.
 *
 * Previously returned raw rows: no customer name, no branch name, and staff as
 * bare ids. The client could resolve most of that against /staff/active, but a
 * staff member who has since been removed is not in that list and rendered as
 * "Former staff" on a bill they had performed.
 */
export async function getInvoice(ctx: Ctx, id: string) {
  const rows = await db
    .select({
      invoice: invoice,
      customerName: customer.name,
      customerPhone: customer.phone,
      branchName: branch.name,
      branchCode: branch.code,
      createdByName: appUser.name,
    })
    .from(invoice)
    .innerJoin(branch, eq(branch.id, invoice.branchId))
    .leftJoin(customer, eq(customer.id, invoice.customerId))
    .leftJoin(appUser, eq(appUser.id, invoice.createdBy))
    .where(and(eq(invoice.id, id), eq(invoice.franchiseId, ctx.franchiseId)))
    .limit(1)

  const found = rows[0]
  if (!found) return null

  // Branch scoping: a non-super-owner may only see their own branch's bills.
  if (ctx.role !== 'super_owner' && found.invoice.branchId !== ctx.branchId) return null

  const lines = await db
    .select({
      id: invoiceItem.id,
      itemType: invoiceItem.itemType,
      serviceId: invoiceItem.serviceId,
      productId: invoiceItem.productId,
      comboId: invoiceItem.comboId,
      name: invoiceItem.name,
      staffId: invoiceItem.staffId,
      staffName: staff.name,
      quantity: invoiceItem.quantity,
      unitPrice: invoiceItem.unitPrice,
      benefitAmount: invoiceItem.benefitAmount,
      discountAmount: invoiceItem.discountAmount,
      lineTotal: invoiceItem.lineTotal,
      commissionAmount: invoiceItem.commissionAmount,
      tipAmount: invoiceItem.tipAmount,
    })
    .from(invoiceItem)
    .leftJoin(staff, eq(staff.id, invoiceItem.staffId))
    .where(eq(invoiceItem.invoiceId, id))

  return {
    invoice: found.invoice,
    customer: found.customerName
      ? { name: found.customerName, phone: found.customerPhone }
      : null,
    branch: { name: found.branchName, code: found.branchCode },
    createdByName: found.createdByName,
    lines,
  }
}

/** Everything the PDF renderer needs, in two round trips. */
export async function getInvoiceForPdf(ctx: Ctx, id: string) {
  const rows = await db
    .select({
      invoice: invoice,
      branchName: branch.name,
      branchCode: branch.code,
      branchAddress: branch.address,
      branchPhone: branch.phone,
      googleReviewUrl: branch.googleReviewUrl,
      branchSettings: branch.settings,
      franchiseName: franchise.name,
      customerName: customer.name,
      customerPhone: customer.phone,
    })
    .from(invoice)
    .innerJoin(branch, eq(branch.id, invoice.branchId))
    .innerJoin(franchise, eq(franchise.id, invoice.franchiseId))
    .leftJoin(customer, eq(customer.id, invoice.customerId))
    .where(and(eq(invoice.id, id), eq(invoice.franchiseId, ctx.franchiseId)))
    .limit(1)

  const found = rows[0]
  if (!found) return null
  if (ctx.role !== 'super_owner' && found.invoice.branchId !== ctx.branchId) return null

  /**
   * Staff may print a bill they rang up, and nothing else.
   *
   * They have no access to the register - not the list, not the detail. This
   * one hole exists so a staff member who takes a payment can hand the
   * customer their receipt. Scoping it to createdBy means it cannot become a
   * way to read bills they had no part in.
   */
  if (ctx.role === 'staff' && found.invoice.createdBy !== ctx.userId) return null

  const lines = await db
    .select({
      name: invoiceItem.name,
      quantity: invoiceItem.quantity,
      unitPrice: invoiceItem.unitPrice,
      benefitAmount: invoiceItem.benefitAmount,
      lineTotal: invoiceItem.lineTotal,
      tipAmount: invoiceItem.tipAmount,
      staffName: staff.name,
    })
    .from(invoiceItem)
    .leftJoin(staff, eq(staff.id, invoiceItem.staffId))
    .where(eq(invoiceItem.invoiceId, id))

  return { ...found, lines }
}

/** Reverses stock and customer counters, then marks the invoice voided. */
export async function voidInvoice(ctx: Ctx, id: string, reason: string) {
  return db.transaction(async (tx) => {
    /*
     * FOR UPDATE: the row is locked until this transaction ends.
     *
     * Without it, two voids of the same bill - a double-click, or two people at
     * two screens - both read status 'completed', both passed the check below,
     * and both reversed the stock, the customer's counters and the membership
     * benefits. The second now waits for the first, re-reads the row, finds it
     * voided, and refuses.
     */
    const rows = await tx
      .select().from(invoice)
      .where(and(eq(invoice.id, id), eq(invoice.franchiseId, ctx.franchiseId)))
      .limit(1)
      .for('update')

    const found = rows[0]
    if (!found) throw new AppError('NOT_FOUND', 'Invoice not found.')
    if (ctx.role !== 'super_owner' && found.branchId !== ctx.branchId) {
      throw new AppError('WRONG_BRANCH', 'That invoice belongs to another branch.')
    }
    if (found.status === 'voided') {
      throw new AppError('BUSINESS_RULE', 'That invoice is already voided.')
    }

    const lines = await tx
      .select().from(invoiceItem).where(eq(invoiceItem.invoiceId, id))

    for (const line of lines.filter((l) => l.productId)) {
      const restored = await tx
        .update(inventoryItem)
        .set({ currentStock: sql`${inventoryItem.currentStock} + ${line.quantity}` })
        .where(and(
          eq(inventoryItem.branchId, found.branchId),
          eq(inventoryItem.productId, line.productId!),
        ))
        .returning({ id: inventoryItem.id })

      if (restored[0]) {
        await tx.insert(inventoryTransaction).values({
          inventoryItemId: restored[0].id,
          type: 'void_reversal',
          quantity: line.quantity,
          referenceId: id,
          performedBy: ctx.userId,
          notes: reason,
        })
      }
    }

    if (found.customerId) {
      await tx
        .update(customer)
        .set({
          totalVisits: sql`greatest(${customer.totalVisits} - 1, 0)`,
          totalSpent: sql`greatest(${customer.totalSpent} - ${found.totalAmount}, 0)`,
          updatedAt: new Date(),
        })
        .where(eq(customer.id, found.customerId))
    }

    /**
     * Hand back every membership benefit this bill consumed.
     *
     * The ledger is what makes this exact: each row says which membership,
     * which kind, and how much. Counters alone could not tell a voided
     * haircut from a voided premium pick, and the customer would silently
     * lose a benefit they never received.
     */
    const redemptions = await tx
      .select()
      .from(membershipRedemption)
      .where(eq(membershipRedemption.invoiceId, id))

    if (redemptions.length > 0) {
      const byMembership = new Map<string, typeof redemptions>()
      for (const r of redemptions) {
        const list = byMembership.get(r.membershipId) ?? []
        list.push(r)
        byMembership.set(r.membershipId, list)
      }

      for (const [membershipId, rows] of byMembership) {
        const count = (kind: string) => rows.filter((r) => r.kind === kind).length
        await tx
          .update(membership)
          .set({
            haircutsRemaining: sql`${membership.haircutsRemaining} + ${count('haircut')}`,
            standardPicksRemaining: sql`${membership.standardPicksRemaining} + ${count('standard')}`,
            premiumPicksRemaining: sql`${membership.premiumPicksRemaining} + ${count('premium')}`,
            // Restoring this also restores the "same benefit not twice" rule,
            // because that is read from the ledger rows deleted below.
            billDiscountUsed: rows.some((r) => r.kind === 'bill_discount')
              ? false
              : sql`${membership.billDiscountUsed}`,
            updatedAt: new Date(),
          })
          .where(eq(membership.id, membershipId))
      }

      await tx
        .delete(membershipRedemption)
        .where(eq(membershipRedemption.invoiceId, id))
    }

    /**
     * A membership SOLD on this bill is cancelled with it - the customer did
     * not pay for it after all. Deliberately after the reversal above, so a
     * bill that both sold a plan and spent its benefits unwinds in order.
     */
    await tx
      .update(membership)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(eq(membership.invoiceId, id))

    const [voided] = await tx
      .update(invoice)
      .set({
        status: 'voided',
        voidedBy: ctx.userId,
        voidedAt: new Date(),
        voidReason: reason,
        updatedAt: new Date(),
      })
      .where(eq(invoice.id, id))
      .returning()

    return voided!
  })
}
