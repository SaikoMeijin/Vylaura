import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { sql } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import { appUser, branch, franchise, invoice, service, serviceCategory } from '../../db/schema/index.js'
import * as repo from './platform.repo.js'

/**
 * FINDING ONE SALON AMONG HUNDREDS.
 *
 * At two salons a list is a list. At three hundred the list IS the product, and
 * the things that break are not visible at small scale:
 *
 * 1. AN ADMINISTRATOR RARELY KNOWS THE REGISTERED NAME. They have an invoice
 *    number prefix, or the address somebody emailed from. Searching only the
 *    franchise name means you must already know the answer to ask the question.
 * 2. THE HEADER CHIPS AND THE FILTERS MUST AGREE. They are separate queries over
 *    the same idea, so a chip reading 3 that opens 5 rows is a bug that only
 *    appears once real salons start going quiet.
 * 3. SUSPENDED IS NOT QUIET. A salon Vylaura switched off for non-payment must
 *    never appear on the list of salons to chase.
 */

const LIVE = '00000000-0000-4000-f000-00000000b001'
const QUIET = '00000000-0000-4000-f000-00000000b002'
const NEW = '00000000-0000-4000-f000-00000000b003'
const OFF = '00000000-0000-4000-f000-00000000b004'
const ALL = [LIVE, QUIET, NEW, OFF]

const B_LIVE = '00000000-0000-4000-f000-00000000b011'
const B_QUIET = '00000000-0000-4000-f000-00000000b012'
const B_NEW = '00000000-0000-4000-f000-00000000b013'
const B_OFF = '00000000-0000-4000-f000-00000000b014'

const CAT = '00000000-0000-4000-f000-00000000b021'
const U_LIVE = '00000000-0000-4000-f000-00000000b031'
const INV_LIVE = '00000000-0000-4000-f000-00000000b051'
const INV_OLD = '00000000-0000-4000-f000-00000000b052'

const page = { page: 1, pageSize: 100 }
const ids = (r: { rows: { id: string }[] }) =>
  r.rows.map((x) => x.id).filter((i) => ALL.includes(i))

const inAll = sql`(${LIVE}, ${QUIET}, ${NEW}, ${OFF})`

async function cleanup() {
  await db.delete(invoice).where(sql`${invoice.franchiseId} in ${inAll}`)
  await db.delete(service).where(sql`${service.franchiseId} in ${inAll}`)
  await db.delete(serviceCategory).where(sql`${serviceCategory.franchiseId} in ${inAll}`)
  await db.delete(appUser).where(sql`${appUser.franchiseId} in ${inAll}`)
  await db.delete(branch).where(sql`${branch.franchiseId} in ${inAll}`)
  await db.delete(franchise).where(sql`${franchise.id} in ${inAll}`)
}

before(async () => {
  await cleanup()
  await db.insert(franchise).values([
    { id: LIVE, name: 'Zenith Search Salon', gstin: '36AABCU9603R1ZQ', phone: '9000000101' },
    { id: QUIET, name: 'Dormant Search Salon', phone: '9000000102' },
    { id: NEW, name: 'Unfinished Search Salon', phone: '9000000103' },
    {
      id: OFF, name: 'Stopped Search Salon', phone: '9000000104',
      suspendedAt: new Date(), suspendedReason: 'Non-payment',
    },
  ])
  await db.insert(branch).values([
    { id: B_LIVE, franchiseId: LIVE, name: 'Zen Main', code: 'ZSS01', address: 'a', phone: '9000000111' },
    { id: B_QUIET, franchiseId: QUIET, name: 'Dorm Main', code: 'DSS01', address: 'b', phone: '9000000112' },
    { id: B_NEW, franchiseId: NEW, name: 'Unfin Main', code: 'USS01', address: 'c', phone: '9000000113' },
    { id: B_OFF, franchiseId: OFF, name: 'Stop Main', code: 'SSS01', address: 'd', phone: '9000000114' },
  ])
  await db.insert(appUser).values({
    id: U_LIVE, franchiseId: LIVE, branchId: B_LIVE,
    email: 'findme@zenithsearch.test', name: 'Zenith Owner', role: 'owner',
  })

  // Everyone except the unfinished one has a catalogue.
  await db.insert(serviceCategory).values({ id: CAT, franchiseId: LIVE, name: 'Hair' })
  await db.insert(service).values(
    [LIVE, QUIET, OFF].map((f, i) => ({
      id: `00000000-0000-4000-f000-00000000b04${i}`,
      franchiseId: f, categoryId: CAT, name: 'Cut', price: '300.00', durationMinutes: 30,
    })),
  )

  // Only the live one has billed recently. The dormant one billed long ago.
  await db.insert(invoice).values([
    {
      id: INV_LIVE, franchiseId: LIVE, branchId: B_LIVE,
      customerId: null, invoiceNumber: 'ZSS01-000001', createdBy: U_LIVE,
      subtotal: '300.00', discountAmount: '0', totalAmount: '300.00',
      paymentMethod: 'cash', status: 'completed', createdAt: new Date(),
    },
    {
      id: INV_OLD, franchiseId: QUIET, branchId: B_QUIET,
      customerId: null, invoiceNumber: 'DSS01-000001', createdBy: U_LIVE,
      subtotal: '300.00', discountAmount: '0', totalAmount: '300.00',
      paymentMethod: 'cash', status: 'completed',
      createdAt: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000),
    },
  ])
})

after(async () => {
  await cleanup()
  await closeDb()
})

test('search finds a salon by its branch code, not just its name', async () => {
  const found = await repo.listFranchises({ ...page, q: 'ZSS01' })
  assert.deepEqual(ids(found), [LIVE], 'an invoice prefix is what an admin actually has')
})

test('search finds a salon by the email its owner writes from', async () => {
  const found = await repo.listFranchises({ ...page, q: 'findme@zenithsearch' })
  assert.deepEqual(ids(found), [LIVE])
})

test('search matches name, GSTIN and phone too', async () => {
  assert.deepEqual(ids(await repo.listFranchises({ ...page, q: 'Dormant Search' })), [QUIET])
  assert.deepEqual(ids(await repo.listFranchises({ ...page, q: '36AABCU9603R1ZQ' })), [LIVE])
  assert.deepEqual(ids(await repo.listFranchises({ ...page, q: '9000000103' })), [NEW])
})

test('a salon with no catalogue is onboarding, not failing', async () => {
  const found = await repo.listFranchises({ ...page, status: 'onboarding' })
  assert.deepEqual(ids(found), [NEW], 'never finished is a different problem from stopped')
})

test('quiet means set up and then stopped, and never includes a suspended salon', async () => {
  const found = ids(await repo.listFranchises({ ...page, status: 'quiet' }))

  assert.ok(found.includes(QUIET), 'billed once, then nothing for weeks')
  assert.ok(!found.includes(LIVE), 'billed today')
  assert.ok(!found.includes(NEW), 'has no menu, so it cannot bill at all')
  assert.ok(
    !found.includes(OFF),
    'Vylaura switched this one off; chasing it would be chasing our own decision',
  )
})

test('the chips and the filters are built from the same definitions', () => {
  /*
   * The obvious version of this test compared `platformTotals().quiet` with the
   * total from the quiet filter. It was FLAKY and correctly so: both are
   * platform-wide counts, they are two separate round trips, and the other test
   * files create and delete franchises in parallel between them. It failed
   * roughly one run in three, on whichever chip happened to be counted while a
   * neighbouring suite held a fixture open.
   *
   * Retrying it would have been hiding a real race behind a loop. So the
   * behaviour that actually matters is split in two, and each half is tested
   * where it can be deterministic:
   *
   *   - WHAT quiet and onboarding MEAN is proved by the tests above, against
   *     fixtures this file owns and nothing else can touch.
   *   - THAT BOTH QUERIES USE THE SAME MEANING is proved here. The two are
   *     module-level `sql` fragments used by both the list and the totals, so
   *     drift is only possible by inlining a copy, which is exactly what this
   *     catches.
   */
  const src = readFileSync(new URL('./platform.repo.ts', import.meta.url), 'utf8')

  for (const fragment of ['noMenu', 'goneQuiet']) {
    // Once to declare it, then at least once in the list filter and once in the
    // header count. The list uses the fragment directly and the totals query
    // interpolates it, so this counts references rather than interpolations.
    const refs = src.split(fragment).length - 1
    assert.ok(
      refs >= 3,
      `${fragment} appears ${refs} time(s): declared once, it must be used by BOTH the list filter and the header count, or a chip will disagree with the rows it opens`,
    )
  }

  /*
   * And the menu check itself is written exactly twice: once inside `noMenu`,
   * and once as the Services column the table displays. `goneQuiet` reuses
   * `noMenu` rather than restating it, which is also the honest way to say what
   * quiet means - a salon that never had a menu is not quiet, it is unfinished.
   */
  const menuChecks = src.split('from service sv').length - 1
  assert.equal(
    menuChecks, 2,
    'a service count was written out again; reuse noMenu or the two will drift apart',
  )
})

test('paging returns a stable slice and a total for the whole match', async () => {
  const all = await repo.listFranchises({ ...page, q: 'Search Salon' })
  assert.equal(all.rows.length, 4)
  assert.equal(all.total, 4)

  const first = await repo.listFranchises({ page: 1, pageSize: 2, q: 'Search Salon' })
  const second = await repo.listFranchises({ page: 2, pageSize: 2, q: 'Search Salon' })

  assert.equal(first.rows.length, 2)
  assert.equal(second.rows.length, 2)
  assert.equal(first.total, 4, 'total counts every match, not the page')

  // Ordering is deterministic, so the two pages must not overlap.
  const seen = new Set([...first.rows, ...second.rows].map((r) => r.id))
  assert.equal(seen.size, 4, 'a row appeared on two pages')
})
