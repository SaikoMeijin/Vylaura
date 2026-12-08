import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { eq, sql } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import { branch, franchise, service, serviceCategory } from '../../db/schema/index.js'
import { commitMenuDraft } from '../catalog/catalog.repo.js'

/**
 * IMPORTING A SALON'S MENU DURING ONBOARDING.
 *
 * A salon cannot raise one bill until its catalogue exists, so the menu is part
 * of opening a salon rather than something that happens afterwards. At
 * onboarding the price list normally arrives as a spreadsheet attached to an
 * email, before the owner has ever signed in, so Vylaura needs to be able to
 * load it on their behalf.
 *
 * WHAT MUST NOT CHANGE is that nothing invents a menu. Provisioning still
 * creates zero services on its own; this imports a list somebody supplied, past
 * the same human confirmation gate as the owner's own import. A wrong price
 * that looks deliberate gets charged to a real customer, and nobody re-checks a
 * menu they did not type.
 *
 * The commit is SHARED with the owner's import rather than copied. Two
 * transactions writing a catalogue would drift, and the one used less often
 * would be the one that rots.
 */

const F = '00000000-0000-4000-c100-00000000d001'
const B = '00000000-0000-4000-c100-00000000d011'
/** A neighbouring salon that must stay untouched. */
const F2 = '00000000-0000-4000-c100-00000000d002'

async function cleanup() {
  await db.delete(service).where(sql`${service.franchiseId} in (${F}, ${F2})`)
  await db.delete(serviceCategory).where(sql`${serviceCategory.franchiseId} in (${F}, ${F2})`)
  await db.delete(branch).where(eq(branch.id, B))
  await db.delete(franchise).where(sql`${franchise.id} in (${F}, ${F2})`)
}

before(async () => {
  await cleanup()
  await db.insert(franchise).values([
    { id: F, name: 'Onboarding Menu Salon' },
    { id: F2, name: 'Neighbouring Menu Salon' },
  ])
  await db.insert(branch).values({
    id: B, franchiseId: F, name: 'OM Main', code: 'OMS01', address: 'a', phone: '9000000201',
  })
})

after(async () => {
  await cleanup()
  await closeDb()
})

test('a salon opens with no menu, which is why importing one is part of onboarding', async () => {
  const rows = await db.select().from(service).where(eq(service.franchiseId, F))
  assert.equal(rows.length, 0, 'provisioning must never invent somebody else\'s price list')
})

test('an onboarding import writes the salon\'s own catalogue', async () => {
  const result = await commitMenuDraft(F, [
    { category: 'Hair', name: 'Any Hair Cut', price: '169.00', gender: 'unisex', isPriceVariable: false },
    { category: 'Hair', name: 'Straightening', price: '2499.00', gender: 'female', isPriceVariable: true },
    { category: 'Colour', name: 'Global Colour', price: '1499.00', gender: 'unisex', isPriceVariable: true },
  ])

  assert.equal(result.servicesCreated, 3)
  assert.equal(result.categoriesCreated, 2)

  const written = await db
    .select({ name: service.name, price: service.price, category: serviceCategory.name })
    .from(service)
    .innerJoin(serviceCategory, eq(serviceCategory.id, service.categoryId))
    .where(eq(service.franchiseId, F))

  assert.equal(written.length, 3)
  const cut = written.find((r) => r.name === 'Any Hair Cut')
  assert.equal(cut?.price, '169.00', 'the price must land exactly as supplied')
  assert.equal(cut?.category, 'Hair')
})

test('it lands in the named salon and touches no other', async () => {
  /*
   * The explicit franchise id IS the safety of this call - there is no ctx and
   * no middleware behind it, so the argument is the only thing keeping one
   * salon's catalogue out of another's.
   */
  const before = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(service).where(eq(service.franchiseId, F2))
  assert.equal(Number(before[0]?.n ?? 0), 0)

  await commitMenuDraft(F, [
    { category: 'Skin', name: 'Clean Up', price: '799.00', gender: 'unisex', isPriceVariable: false },
  ])

  const after = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(service).where(eq(service.franchiseId, F2))
  assert.equal(
    Number(after[0]?.n ?? 0), 0,
    'a commit named one franchise and wrote into another',
  )

  const mine = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(service).where(eq(service.franchiseId, F))
  assert.equal(Number(mine[0]?.n ?? 0), 4, 'the four rows imported so far')
})

/**
 * The import must not quietly undo a suspension. Suspending a salon means
 * nothing about it changes until the matter is settled, and a catalogue
 * appearing in a switched-off account contradicts that.
 */
test('the route refuses to import into a suspended salon', () => {
  const routes = readFileSync(new URL('./platform.routes.ts', import.meta.url), 'utf8')
  const commit = routes.slice(routes.indexOf("'/franchises/:id/menu'"))

  assert.ok(
    commit.includes('suspendedAt'),
    'the menu commit must check suspension before writing',
  )
  assert.ok(
    commit.indexOf('suspendedAt') < commit.indexOf('commitMenuDraft'),
    'the check must run BEFORE the write, not after it',
  )
})

/**
 * Both surfaces write catalogues through the same transaction. A second copy in
 * the platform module would drift, and the copy used less often is the one that
 * rots unnoticed.
 */
test('the owner import and the onboarding import share one commit', () => {
  const platform = readFileSync(new URL('./platform.routes.ts', import.meta.url), 'utf8')
  const catalog = readFileSync(
    new URL('../catalog/catalog.routes.ts', import.meta.url), 'utf8',
  )

  assert.ok(platform.includes("from '../catalog/catalog.repo.js'"))
  assert.ok(platform.includes('commitMenuDraft'))
  assert.ok(catalog.includes('commitMenuDraft'))
})
