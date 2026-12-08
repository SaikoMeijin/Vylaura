import type { Ctx } from '../../lib/context.js'
import { assertOwnBranchOrShared, resolveBranchScope } from '../../lib/context.js'
import { AppError, businessRule, isUniqueViolation, notFound } from '../../lib/errors.js'
import { fromPaise, toPaise } from '../../lib/money.js'
import { activeRulesAt } from '../billing/rules.js'
import type { StoredRule } from '../billing/rules.js'
import * as repo from './catalog.repo.js'
import type {
  CreateComboInput, CreateServiceInput, ListCombosQuery, ListServicesQuery,
} from './catalog.schema.js'

// ---------------------------------------------------------------- categories

export const listCategories = (ctx: Ctx) => repo.listCategories(ctx)

export async function createCategory(ctx: Ctx, input: { name: string; sortOrder?: number }) {
  try {
    return await repo.createCategory(ctx, input)
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new AppError('CONFLICT', `A category called "${input.name}" already exists.`)
    }
    throw err
  }
}

export async function updateCategory(ctx: Ctx, id: string, patch: Record<string, unknown>) {
  const row = await repo.updateCategory(ctx, id, patch)
  if (!row) throw notFound('Category')
  return row
}

export async function deleteCategory(ctx: Ctx, id: string) {
  const inUse = await repo.countServicesInCategory(ctx, id)
  if (inUse > 0) {
    // Deleting would orphan services and break the services page. Tell the
    // owner what to do rather than silently cascading.
    throw businessRule(
      `Move or remove the ${inUse} service${inUse === 1 ? '' : 's'} in this category first.`,
      { serviceCount: inUse },
    )
  }
  const row = await repo.softDeleteCategory(ctx, id)
  if (!row) throw notFound('Category')
  return { id: row.id }
}

// ------------------------------------------------------------------ services

export async function listServices(ctx: Ctx, query: ListServicesQuery) {
  const branchId = resolveBranchScope(ctx, query.branchId)
  return repo.listServices(ctx, { ...query, branchId })
}

export async function createService(ctx: Ctx, input: CreateServiceInput) {
  // A null branchId is a franchise-wide service; anything else has to be the
  // caller's own branch. Without this an Owner could add a service to another
  // branch's menu, priced however they liked.
  assertOwnBranchOrShared(ctx, input.branchId)

  if (!(await repo.categoryExists(ctx, input.categoryId))) {
    throw notFound('Category')
  }
  return repo.createService(ctx, {
    categoryId: input.categoryId,
    branchId: input.branchId ?? null,
    name: input.name,
    gender: input.gender,
    price: input.price,
    isPriceVariable: input.isPriceVariable,
    isBasicHaircut: input.isBasicHaircut,
    inStandardPool: input.inStandardPool,
    inPremiumPool: input.inPremiumPool,
  })
}

export async function updateService(ctx: Ctx, id: string, patch: Record<string, unknown>) {
  if (typeof patch.categoryId === 'string' && !(await repo.categoryExists(ctx, patch.categoryId))) {
    throw notFound('Category')
  }
  // Editing a service exclusive to another branch changes that branch's prices.
  const existing = await repo.findService(ctx, id)
  if (!existing) throw notFound('Service')
  assertOwnBranchOrShared(ctx, existing.branchId)
  if ('branchId' in patch) assertOwnBranchOrShared(ctx, patch.branchId as string | null)

  const row = await repo.updateService(ctx, id, patch)
  if (!row) throw notFound('Service')
  return row
}

export async function deleteService(ctx: Ctx, id: string) {
  const existing = await repo.findService(ctx, id)
  if (!existing) throw notFound('Service')
  assertOwnBranchOrShared(ctx, existing.branchId)

  const row = await repo.softDeleteService(ctx, id)
  if (!row) throw notFound('Service')
  return { id: row.id }
}

// -------------------------------------------------------------------- combos

/** Adds the computed savings the Combos page shows; neither value is stored. */
function withSavings(combo: {
  comboPrice: string
  services: { price: string; quantity: number }[]
}) {
  const listPaise = combo.services.reduce(
    (sum, s) => sum + toPaise(s.price) * s.quantity, 0,
  )
  return {
    ...combo,
    originalPrice: fromPaise(listPaise),
    savings: fromPaise(Math.max(listPaise - toPaise(combo.comboPrice), 0)),
  }
}

export async function listCombos(ctx: Ctx, query: ListCombosQuery) {
  const branchId = resolveBranchScope(ctx, query.branchId)
  const combos = await repo.listCombos(ctx, { ...query, branchId })
  return combos.map(withSavings)
}

async function assertServicesBelongHere(ctx: Ctx, branchId: string | null, ids: string[]) {
  const found = await repo.servicesExist(ctx, branchId, ids)
  const missing = ids.filter((id) => !found.includes(id))
  if (missing.length > 0) {
    throw new AppError(
      'VALIDATION_FAILED',
      'One of those services is not available here.',
      { serviceIds: missing },
    )
  }
}

export async function createCombo(ctx: Ctx, input: CreateComboInput) {
  assertOwnBranchOrShared(ctx, input.branchId)
  const branchId = input.branchId ?? null
  await assertServicesBelongHere(ctx, branchId, input.services.map((s) => s.serviceId))

  const combo = await repo.createCombo(ctx, {
    name: input.name,
    branchId,
    gender: input.gender,
    comboPrice: input.comboPrice,
    services: input.services,
  })
  return combo
}

export async function updateCombo(ctx: Ctx, id: string, patch: {
  services?: { serviceId: string; quantity: number }[]
  [k: string]: unknown
}) {
  const { services, ...fields } = patch

  if (services) {
    const existing = await repo.updateCombo(ctx, id, {})
    await assertServicesBelongHere(
      ctx,
      existing?.branchId ?? null,
      services.map((s) => s.serviceId),
    )
    await repo.replaceComboServices(ctx, id, services)
  }

  const row = Object.keys(fields).length > 0
    ? await repo.updateCombo(ctx, id, fields)
    : await repo.updateCombo(ctx, id, {})

  if (!row) throw notFound('Combo')
  return row
}

export async function deleteCombo(ctx: Ctx, id: string) {
  const existing = await repo.findCombo(ctx, id)
  if (!existing) throw notFound('Combo')
  assertOwnBranchOrShared(ctx, existing.branchId)

  const row = await repo.softDeleteCombo(ctx, id)
  if (!row) throw notFound('Combo')
  return { id: row.id }
}

// ----------------------------------------------------------- discount rules

export async function listDiscountRules(ctx: Ctx, branchIdParam?: string) {
  const branchId = resolveBranchScope(ctx, branchIdParam)
  return repo.listDiscountRules(ctx, branchId)
}

/**
 * What the billing screen calls on load - only the rules live RIGHT NOW for
 * this branch. Drives the "Off-peak discount will apply (15%)" banner.
 */
export async function applicableRules(ctx: Ctx, branchIdParam?: string, at = new Date()) {
  const branchId = resolveBranchScope(ctx, branchIdParam)
  if (!branchId) throw businessRule('Choose a branch first.')

  const stored = await repo.listDiscountRules(ctx, branchId)
  return activeRulesAt(stored.filter((r) => r.isActive) as StoredRule[], at)
}

export async function createDiscountRule(ctx: Ctx, input: Record<string, unknown>) {
  // A rule pinned to another branch would discount their bills, not ours.
  assertOwnBranchOrShared(ctx, input.branchId as string | null | undefined)
  return repo.createDiscountRule(ctx, { ...input, branchId: input.branchId ?? null })
}

export async function updateDiscountRule(ctx: Ctx, id: string, patch: Record<string, unknown>) {
  const existing = await repo.findDiscountRule(ctx, id)
  if (!existing) throw notFound('Discount rule')
  assertOwnBranchOrShared(ctx, existing.branchId)

  const row = await repo.updateDiscountRule(ctx, id, patch)
  if (!row) throw notFound('Discount rule')
  return row
}

export async function deleteDiscountRule(ctx: Ctx, id: string) {
  const existing = await repo.findDiscountRule(ctx, id)
  if (!existing) throw notFound('Discount rule')
  assertOwnBranchOrShared(ctx, existing.branchId)

  const row = await repo.softDeleteDiscountRule(ctx, id)
  if (!row) throw notFound('Discount rule')
  return { id: row.id }
}

/**
 * Writes a reviewed menu draft into the catalogue.
 *
 * The rows arriving here are the ones the owner had ON SCREEN after editing,
 * re-validated by the route. Nothing about the earlier parse is trusted: a
 * draft that has been round a browser is input like any other.
 */
export const commitMenuDraft = (ctx: Ctx, rows: {
  category: string
  name: string
  price: string
  gender: 'male' | 'female' | 'unisex'
  isPriceVariable: boolean
}[]) => repo.commitMenuDraft(ctx.franchiseId, rows)
