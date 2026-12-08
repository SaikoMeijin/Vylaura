import { and, asc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { db } from '../../db/client.js'
import {
  discountRule, service, serviceCategory, serviceCombo, serviceComboItem,
} from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import { parsePriceSearch } from '../../lib/price-search.js'

/**
 * Catalogue reads are scoped by franchise AND branch: a service is either
 * franchise-wide (branchId null) or exclusive to one branch. Dropping the
 * branch predicate here is what let Branch A bill Branch B's price list -
 * see the regression case in isolation.test.ts.
 */
const branchVisible = (col: AnyPgColumn, branchId: string | null) =>
  branchId ? or(isNull(col), eq(col, branchId)) : undefined

// ---------------------------------------------------------------- categories

export async function listCategories(ctx: Ctx) {
  return db
    .select({
      id: serviceCategory.id,
      name: serviceCategory.name,
      sortOrder: serviceCategory.sortOrder,
      isActive: serviceCategory.isActive,
      serviceCount: sql<number>`count(${service.id})::int`,
    })
    .from(serviceCategory)
    .leftJoin(service, and(eq(service.categoryId, serviceCategory.id), isNull(service.deletedAt)))
    .where(and(
      eq(serviceCategory.franchiseId, ctx.franchiseId),
      isNull(serviceCategory.deletedAt),
    ))
    .groupBy(serviceCategory.id)
    .orderBy(asc(serviceCategory.sortOrder), asc(serviceCategory.name))
}

export async function createCategory(ctx: Ctx, input: { name: string; sortOrder?: number }) {
  const [row] = await db
    .insert(serviceCategory)
    .values({ franchiseId: ctx.franchiseId, name: input.name, sortOrder: input.sortOrder ?? 0 })
    .returning()
  return row!
}

export async function updateCategory(ctx: Ctx, id: string, patch: {
  name?: string; sortOrder?: number; isActive?: boolean
}) {
  const [row] = await db
    .update(serviceCategory)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(
      eq(serviceCategory.id, id),
      eq(serviceCategory.franchiseId, ctx.franchiseId),
      isNull(serviceCategory.deletedAt),
    ))
    .returning()
  return row ?? null
}

export async function categoryExists(ctx: Ctx, id: string) {
  const rows = await db
    .select({ id: serviceCategory.id })
    .from(serviceCategory)
    .where(and(
      eq(serviceCategory.id, id),
      eq(serviceCategory.franchiseId, ctx.franchiseId),
      isNull(serviceCategory.deletedAt),
    ))
    .limit(1)
  return rows.length > 0
}

/** Refuses to orphan services - the caller turns this into a clear message. */
export async function countServicesInCategory(ctx: Ctx, categoryId: string) {
  const rows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(service)
    .where(and(
      eq(service.categoryId, categoryId),
      eq(service.franchiseId, ctx.franchiseId),
      isNull(service.deletedAt),
    ))
  return Number(rows[0]?.n ?? 0)
}

export async function softDeleteCategory(ctx: Ctx, id: string) {
  const [row] = await db
    .update(serviceCategory)
    .set({ deletedAt: new Date() })
    .where(and(eq(serviceCategory.id, id), eq(serviceCategory.franchiseId, ctx.franchiseId)))
    .returning()
  return row ?? null
}

// ------------------------------------------------------------------ services

export async function listServices(ctx: Ctx, filters: {
  branchId: string | null
  categoryId?: string
  /** Customer gender - returns matching plus unisex, which is the billing view. */
  gender?: 'male' | 'female'
  search?: string
  includeInactive?: boolean
}) {
  const term = filters.search?.trim()

  return db
    .select({
      id: service.id,
      name: service.name,
      price: service.price,
      gender: service.gender,
      isPriceVariable: service.isPriceVariable,
      discountPercent: service.discountPercent,
      isBasicHaircut: service.isBasicHaircut,
      inStandardPool: service.inStandardPool,
      inPremiumPool: service.inPremiumPool,
      isActive: service.isActive,
      branchId: service.branchId,
      categoryId: service.categoryId,
      categoryName: serviceCategory.name,
      categorySortOrder: serviceCategory.sortOrder,
    })
    .from(service)
    .innerJoin(serviceCategory, eq(serviceCategory.id, service.categoryId))
    .where(and(
      eq(service.franchiseId, ctx.franchiseId),
      branchVisible(service.branchId, filters.branchId),
      isNull(service.deletedAt),
      filters.includeInactive ? undefined : eq(service.isActive, true),
      filters.categoryId ? eq(service.categoryId, filters.categoryId) : undefined,
      filters.gender ? inArray(service.gender, [filters.gender, 'unisex']) : undefined,
      term ? matchNameOrPrice(service.name, service.price, term) : undefined,
    ))
    .orderBy(asc(serviceCategory.sortOrder), asc(service.name))
}

/**
 * Name OR price. A purely numeric term also matches on the amount.
 *
 * ORed rather than switched, so a service literally named "99" is still found
 * by name and nothing that worked before stops working.
 */
function matchNameOrPrice(
  nameColumn: AnyPgColumn,
  priceColumn: AnyPgColumn,
  rawTerm: string,
) {
  const term = rawTerm.trim()
  const byName = ilike(nameColumn, `%${term}%`)
  const price = parsePriceSearch(term)
  if (!price) return byName

  /*
   * A whole number matches anything that ROUNDS to it, so 169 finds 168.60 as
   * well as 169.00 - nobody types the paise. Typing them still works and then
   * means exactly that price.
   */
  const byPrice = price.kind === 'rounded'
    ? sql`round(${priceColumn}) = ${price.value}`
    : sql`${priceColumn} = ${price.value}::numeric`

  return or(byName, byPrice)
}

export async function createService(ctx: Ctx, input: {
  categoryId: string
  branchId: string | null
  name: string
  gender: 'male' | 'female' | 'unisex'
  price: string
  discountPercent?: string
  isPriceVariable: boolean
  isBasicHaircut: boolean
  inStandardPool: boolean
  inPremiumPool: boolean
}) {
  const [row] = await db
    .insert(service)
    .values({ ...input, franchiseId: ctx.franchiseId })
    .returning()
  return row!
}

export async function updateService(ctx: Ctx, id: string, patch: Record<string, unknown>) {
  const [row] = await db
    .update(service)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(
      eq(service.id, id),
      eq(service.franchiseId, ctx.franchiseId),
      isNull(service.deletedAt),
    ))
    .returning()
  return row ?? null
}

/**
 * Soft delete only. A hard delete would break every historical invoice line
 * that points at this service - and those lines are what the "most sold /
 * never sold" report is built from.
 */
export async function softDeleteService(ctx: Ctx, id: string) {
  const [row] = await db
    .update(service)
    .set({ deletedAt: new Date(), isActive: false })
    .where(and(eq(service.id, id), eq(service.franchiseId, ctx.franchiseId)))
    .returning()
  return row ?? null
}

// -------------------------------------------------------------------- combos

export async function listCombos(ctx: Ctx, filters: {
  branchId: string | null
  gender?: 'male' | 'female'
  includeInactive?: boolean
  /**
   * Matches the COMBO's own name only, not the names of the services inside it.
   *
   * Searching the contents would be a different feature and a surprising one:
   * "Shaving" would return every package that happens to contain a shave, which
   * on a menu built from combos is most of them. The management screen is a list
   * of packages, so the search is over package names.
   */
  search?: string
}) {
  const rows = await db
    .select({
      comboId: serviceCombo.id,
      comboName: serviceCombo.name,
      comboPrice: serviceCombo.comboPrice,
      comboGender: serviceCombo.gender,
      isActive: serviceCombo.isActive,
      branchId: serviceCombo.branchId,
      serviceId: service.id,
      serviceName: service.name,
      servicePrice: service.price,
      quantity: serviceComboItem.quantity,
    })
    .from(serviceCombo)
    .innerJoin(serviceComboItem, eq(serviceComboItem.comboId, serviceCombo.id))
    .innerJoin(service, eq(service.id, serviceComboItem.serviceId))
    .where(and(
      eq(serviceCombo.franchiseId, ctx.franchiseId),
      branchVisible(serviceCombo.branchId, filters.branchId),
      isNull(serviceCombo.deletedAt),
      filters.includeInactive ? undefined : eq(serviceCombo.isActive, true),
      filters.gender ? inArray(serviceCombo.gender, [filters.gender, 'unisex']) : undefined,
      filters.search
        ? matchNameOrPrice(serviceCombo.name, serviceCombo.comboPrice, filters.search)
        : undefined,
    ))
    .orderBy(asc(serviceCombo.comboPrice))

  const byId = new Map<string, {
    id: string; name: string; comboPrice: string
    gender: 'male' | 'female' | 'unisex'; isActive: boolean; branchId: string | null
    services: { id: string; name: string; price: string; quantity: number }[]
  }>()

  for (const r of rows) {
    let entry = byId.get(r.comboId)
    if (!entry) {
      entry = {
        id: r.comboId, name: r.comboName, comboPrice: r.comboPrice,
        gender: r.comboGender, isActive: r.isActive, branchId: r.branchId,
        services: [],
      }
      byId.set(r.comboId, entry)
    }
    entry.services.push({
      id: r.serviceId, name: r.serviceName, price: r.servicePrice, quantity: r.quantity,
    })
  }

  return [...byId.values()]
}

export async function createCombo(ctx: Ctx, input: {
  name: string
  branchId: string | null
  gender: 'male' | 'female' | 'unisex'
  comboPrice: string
  services: { serviceId: string; quantity: number }[]
}) {
  return db.transaction(async (tx) => {
    const [combo] = await tx
      .insert(serviceCombo)
      .values({
        franchiseId: ctx.franchiseId,
        branchId: input.branchId,
        name: input.name,
        gender: input.gender,
        comboPrice: input.comboPrice,
      })
      .returning()

    await tx.insert(serviceComboItem).values(
      input.services.map((s) => ({ comboId: combo!.id, ...s })),
    )

    return combo!
  })
}

export async function replaceComboServices(ctx: Ctx, comboId: string, services: {
  serviceId: string; quantity: number
}[]) {
  return db.transaction(async (tx) => {
    await tx.delete(serviceComboItem).where(eq(serviceComboItem.comboId, comboId))
    await tx.insert(serviceComboItem).values(
      services.map((s) => ({ comboId, ...s })),
    )
  })
}

export async function updateCombo(ctx: Ctx, id: string, patch: Record<string, unknown>) {
  const [row] = await db
    .update(serviceCombo)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(
      eq(serviceCombo.id, id),
      eq(serviceCombo.franchiseId, ctx.franchiseId),
      isNull(serviceCombo.deletedAt),
    ))
    .returning()
  return row ?? null
}

export async function softDeleteCombo(ctx: Ctx, id: string) {
  const [row] = await db
    .update(serviceCombo)
    .set({ deletedAt: new Date(), isActive: false })
    .where(and(eq(serviceCombo.id, id), eq(serviceCombo.franchiseId, ctx.franchiseId)))
    .returning()
  return row ?? null
}

/** Verifies every service in a combo actually belongs to this franchise/branch. */
export async function servicesExist(ctx: Ctx, branchId: string | null, ids: string[]) {
  if (ids.length === 0) return []
  const rows = await db
    .select({ id: service.id })
    .from(service)
    .where(and(
      inArray(service.id, ids),
      eq(service.franchiseId, ctx.franchiseId),
      branchVisible(service.branchId, branchId),
      isNull(service.deletedAt),
    ))
  return rows.map((r) => r.id)
}

// ----------------------------------------------------------- discount rules

export async function listDiscountRules(ctx: Ctx, branchId: string | null) {
  return db
    .select()
    .from(discountRule)
    .where(and(
      eq(discountRule.franchiseId, ctx.franchiseId),
      branchVisible(discountRule.branchId, branchId),
      isNull(discountRule.deletedAt),
    ))
    .orderBy(asc(discountRule.name))
}

export async function createDiscountRule(ctx: Ctx, input: Record<string, unknown>) {
  const [row] = await db
    .insert(discountRule)
    .values({ ...input, franchiseId: ctx.franchiseId } as typeof discountRule.$inferInsert)
    .returning()
  return row!
}

export async function updateDiscountRule(ctx: Ctx, id: string, patch: Record<string, unknown>) {
  const [row] = await db
    .update(discountRule)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(
      eq(discountRule.id, id),
      eq(discountRule.franchiseId, ctx.franchiseId),
      isNull(discountRule.deletedAt),
    ))
    .returning()
  return row ?? null
}

export async function softDeleteDiscountRule(ctx: Ctx, id: string) {
  const [row] = await db
    .update(discountRule)
    .set({ deletedAt: new Date(), isActive: false })
    .where(and(eq(discountRule.id, id), eq(discountRule.franchiseId, ctx.franchiseId)))
    .returning()
  return row ?? null
}

/**
 * Single-row lookups used by the authorisation guards in the service layer.
 *
 * They return branchId so the caller can tell a franchise-wide item from one
 * belonging to a branch that is not theirs - see assertOwnBranchOrShared.
 */
export async function findService(ctx: Ctx, id: string) {
  const rows = await db
    .select({ id: service.id, branchId: service.branchId })
    .from(service)
    .where(and(
      eq(service.id, id),
      eq(service.franchiseId, ctx.franchiseId),
      isNull(service.deletedAt),
    ))
    .limit(1)
  return rows[0] ?? null
}

export async function findCombo(ctx: Ctx, id: string) {
  const rows = await db
    .select({ id: serviceCombo.id, branchId: serviceCombo.branchId })
    .from(serviceCombo)
    .where(and(
      eq(serviceCombo.id, id),
      eq(serviceCombo.franchiseId, ctx.franchiseId),
      isNull(serviceCombo.deletedAt),
    ))
    .limit(1)
  return rows[0] ?? null
}

export async function findDiscountRule(ctx: Ctx, id: string) {
  const rows = await db
    .select({ id: discountRule.id, branchId: discountRule.branchId })
    .from(discountRule)
    .where(and(
      eq(discountRule.id, id),
      eq(discountRule.franchiseId, ctx.franchiseId),
      isNull(discountRule.deletedAt),
    ))
    .limit(1)
  return rows[0] ?? null
}

/**
 * Writes a reviewed menu draft into the catalogue, in ONE transaction.
 *
 * All or nothing. A partly imported menu is worse than none: the owner cannot
 * tell which half arrived, and re-running it would duplicate everything that
 * did.
 *
 * Categories are matched by name, case-insensitively, and created only when
 * they do not already exist - so importing a revised price list next year adds
 * to the existing structure instead of producing "Colour" twice.
 *
 * Every service lands with BOTH membership pools false. Which services a
 * membership covers is a business judgement made with the whole catalogue in
 * view, not something written on a price list, and defaulting it to true would
 * quietly give away expensive work.
 */
/**
 * TAKES A FRANCHISE ID, NOT A CTX, AND THAT IS DELIBERATE.
 *
 * Everything else in this file takes `ctx` first, because a missing tenant
 * filter is a cross-branch leak. This one is called from two surfaces that do
 * not share a shape: an owner importing their own menu, who has a ctx, and
 * Vylaura provisioning a salon during onboarding, which has no tenant context
 * at all and must never fabricate one.
 *
 * The honest options were a duplicated copy of this transaction in the platform
 * module, or a fake ctx with somebody else's franchise in it. Both are worse:
 * the copy drifts, and a fake ctx is exactly the shape of the bug the ctx rule
 * exists to prevent. An explicit franchise id makes the tenant a visible
 * argument at every call site instead.
 */
export async function commitMenuDraft(franchiseId: string, rows: {
  category: string
  name: string
  price: string
  gender: 'male' | 'female' | 'unisex'
  isPriceVariable: boolean
}[]) {
  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: serviceCategory.id, name: serviceCategory.name })
      .from(serviceCategory)
      .where(and(
        eq(serviceCategory.franchiseId, franchiseId),
        isNull(serviceCategory.deletedAt),
      ))

    const byName = new Map(existing.map((c) => [c.name.trim().toLowerCase(), c.id]))
    let categoriesCreated = 0

    // Preserve the order the categories appear in the draft, so the billing
    // screen reads like the salon's own menu rather than alphabetically.
    const wanted: string[] = []
    for (const row of rows) {
      const key = row.category.trim().toLowerCase()
      if (!byName.has(key) && !wanted.includes(key)) wanted.push(key)
    }

    let sortOrder = existing.length
    for (const key of wanted) {
      const label = rows.find((r) => r.category.trim().toLowerCase() === key)!.category.trim()
      const [created] = await tx
        .insert(serviceCategory)
        .values({ franchiseId: franchiseId, name: label, sortOrder: sortOrder * 10 })
        .returning({ id: serviceCategory.id })
      byName.set(key, created!.id)
      categoriesCreated += 1
      sortOrder += 1
    }

    const inserted = await tx.insert(service).values(
      rows.map((row) => ({
        franchiseId: franchiseId,
        categoryId: byName.get(row.category.trim().toLowerCase())!,
        branchId: null,
        name: row.name.trim(),
        gender: row.gender,
        price: row.price,
        isPriceVariable: row.isPriceVariable,
        isBasicHaircut: false,
        inStandardPool: false,
        inPremiumPool: false,
      })),
    ).returning({ id: service.id })

    return { categoriesCreated, servicesCreated: inserted.length }
  })
}
