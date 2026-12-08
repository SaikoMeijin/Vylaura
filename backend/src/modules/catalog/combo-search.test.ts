import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { eq } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import {
  branch, franchise, service, serviceCategory, serviceCombo, serviceComboItem,
} from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import { listCombos } from './catalog.repo.js'

/**
 * SEARCHING THE COMBOS TAB.
 *
 * The Services screen has one search box serving two tabs. It relabelled itself
 * "Search combos" and then did nothing, because the combo list never received
 * the term - the query had no `search` field at any layer. A control that looks
 * live and ignores you reads as broken software, not as a missing feature.
 */

const F = '00000000-0000-4000-e500-00000000f001'
const B = '00000000-0000-4000-e500-00000000f011'
const CAT = '00000000-0000-4000-e500-00000000f021'
const S1 = '00000000-0000-4000-e500-00000000f031'
const S2 = '00000000-0000-4000-e500-00000000f032'
const C_GROOM = '00000000-0000-4000-e500-00000000f041'
const C_BRIDAL = '00000000-0000-4000-e500-00000000f042'

const ctx: Ctx = {
  userId: '00000000-0000-4000-e500-00000000f051',
  franchiseId: F, branchId: null, role: 'super_owner',
  email: 'owner@combo.test', staffId: null,
}

async function cleanup() {
  await db.delete(serviceComboItem).where(eq(serviceComboItem.comboId, C_GROOM))
  await db.delete(serviceComboItem).where(eq(serviceComboItem.comboId, C_BRIDAL))
  await db.delete(serviceCombo).where(eq(serviceCombo.franchiseId, F))
  await db.delete(service).where(eq(service.franchiseId, F))
  await db.delete(serviceCategory).where(eq(serviceCategory.franchiseId, F))
  await db.delete(branch).where(eq(branch.franchiseId, F))
  await db.delete(franchise).where(eq(franchise.id, F))
}

before(async () => {
  await cleanup()
  await db.insert(franchise).values({ id: F, name: 'Combo Search Salon' })
  await db.insert(branch).values({ id: B, franchiseId: F, code: 'CS01', name: 'Main' })
  await db.insert(serviceCategory).values({
    id: CAT, franchiseId: F, name: 'Grooming', sortOrder: 1,
  })
  await db.insert(service).values([
    { id: S1, franchiseId: F, categoryId: CAT, name: 'Shaving', price: '69.00', gender: 'male' },
    { id: S2, franchiseId: F, categoryId: CAT, name: 'Hair Cut', price: '129.00', gender: 'unisex' },
  ])
  await db.insert(serviceCombo).values([
    { id: C_GROOM, franchiseId: F, name: "Gentleman's Combo", comboPrice: '349.00', gender: 'male' },
    { id: C_BRIDAL, franchiseId: F, name: 'Bridal Package', comboPrice: '4999.00', gender: 'female' },
  ])
  await db.insert(serviceComboItem).values([
    { comboId: C_GROOM, serviceId: S1, quantity: 1 },
    { comboId: C_GROOM, serviceId: S2, quantity: 1 },
    { comboId: C_BRIDAL, serviceId: S2, quantity: 1 },
  ])
})

after(async () => {
  await cleanup()
  await closeDb()
})

test('no search term returns every combo', async () => {
  const rows = await listCombos(ctx, { branchId: null, includeInactive: true })
  assert.equal(rows.length, 2)
})

test('a term narrows the list to matching combo names', async () => {
  const rows = await listCombos(ctx, {
    branchId: null, includeInactive: true, search: 'bridal',
  })
  assert.equal(rows.length, 1)
  assert.equal(rows[0]!.name, 'Bridal Package')
})

test('the search is case-insensitive and matches part of a name', async () => {
  const rows = await listCombos(ctx, {
    branchId: null, includeInactive: true, search: 'GENTLE',
  })
  assert.equal(rows.length, 1)
  assert.equal(rows[0]!.name, "Gentleman's Combo")
})

test('the search is over the combo name, NOT the services inside it', async () => {
  /*
   * "Shaving" is a service in Gentleman's Combo. Matching on contents would
   * return every package containing a shave, which on a menu built from combos
   * is most of them - and an owner looking for a package by name would get a
   * list that looks unfiltered.
   */
  const rows = await listCombos(ctx, {
    branchId: null, includeInactive: true, search: 'Shaving',
  })
  assert.equal(rows.length, 0, 'a service name matched a combo')
})

test('a combo still carries all of its services when the search matched', async () => {
  const rows = await listCombos(ctx, {
    branchId: null, includeInactive: true, search: 'Gentleman',
  })
  /*
   * The query joins the items, so a WHERE on the combo name must not drop the
   * rows that build the services array - a combo returned with one of its two
   * services would be priced wrongly on screen.
   */
  assert.equal(rows[0]!.services.length, 2, 'the matched combo lost a service')
})

test('a term matching nothing returns an empty list, not everything', async () => {
  const rows = await listCombos(ctx, {
    branchId: null, includeInactive: true, search: 'zzzznope',
  })
  assert.equal(rows.length, 0)
})
