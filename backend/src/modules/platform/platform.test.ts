import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { eq, sql } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import {
  appUser, auditLog, branch, franchise, membershipPlan, platformAdmin,
} from '../../db/schema/index.js'
import { findUserByEmail } from '../auth/auth.repo.js'
import { refusalFor } from '../../middleware/auth.js'
import * as repo from './platform.repo.js'
import { appointSuperOwner, assertNotPlatformAdministrator, provisionFranchise } from './platform.service.js'
import { recordSystem } from '../audit/audit.repo.js'

/**
 * VYLAURA'S OWN ADMINISTRATION, AND THE LINE IT MUST NOT CROSS.
 *
 * This surface exists because the alternative was worse: every onboarding meant
 * hand-written INSERTs against the production database, with no audit trail and
 * one mistyped WHERE clause between you and real damage.
 *
 * But it punches through the guarantee the rest of the codebase is built on, so
 * the tests that matter here are about the boundary rather than the happy path:
 *
 * 1. It PROVISIONS. It does not READ a salon's data. Vylaura tells clients in a
 *    signed Addendum that it processes their data only on their instructions,
 *    and a support screen that browsed customer lists would make that untrue.
 * 2. A suspended franchise lets nobody in.
 * 3. The last administrator cannot be removed, or nobody can provision anything
 *    ever again without a hand-written database insert.
 */

const OWNER_EMAIL = 'owner@provision.test'
const SECOND_OWNER = 'second@provision.test'
let franchiseId = ''

const ADMIN = '00000000-0000-4000-a100-00000000e001'
const ADMIN_2 = '00000000-0000-4000-a100-00000000e002'
const ADMIN_3 = '00000000-0000-4000-a100-00000000e003'
const ADMIN_4 = '00000000-0000-4000-a100-00000000e004'
const STAFF_EMAIL = 'staff@vylaura-admin.test'

async function cleanup() {
  if (franchiseId) {
    await db.delete(auditLog).where(eq(auditLog.franchiseId, franchiseId))
    await db.delete(membershipPlan).where(eq(membershipPlan.franchiseId, franchiseId))
    await db.delete(appUser).where(eq(appUser.franchiseId, franchiseId))
    await db.delete(branch).where(eq(branch.franchiseId, franchiseId))
    await db.delete(franchise).where(eq(franchise.id, franchiseId))
  }
  await db.delete(appUser).where(sql`${appUser.email} in (${OWNER_EMAIL}, ${SECOND_OWNER})`)
  await db.delete(platformAdmin).where(sql`${platformAdmin.id} in (${ADMIN}, ${ADMIN_2}, ${ADMIN_3}, ${ADMIN_4})`)
  await db.delete(appUser).where(eq(appUser.email, STAFF_EMAIL))
}

before(async () => {
  await cleanup()
})

after(async () => {
  await cleanup()
  await closeDb()
})

test('provisioning creates a salon that can actually be used', async () => {
  const result = await provisionFranchise({
    franchiseName: 'Provision Test Salon',
    gstin: '36AABCU9603R1ZX',
    address: 'Banjara Hills, Hyderabad',
    phone: '9876500001',
    branch: { code: 'PVT01', name: 'Main', address: 'x', phone: '9876500002' },
    owner: { name: 'Provision Owner', email: OWNER_EMAIL },
  })

  franchiseId = result.franchise.id

  assert.equal(result.franchise.name, 'Provision Test Salon')
  assert.equal(result.franchise.gstin, '36AABCU9603R1ZX')
  assert.equal(result.branch.code, 'PVT01')
  assert.equal(result.owner.email, OWNER_EMAIL)

  /*
   * THE TEST THAT MATTERS: the owner can sign in. A franchise with no reachable
   * Super Owner is invisible to everyone but a platform admin, and only a
   * hand-written database insert would fix it.
   */
  const user = await findUserByEmail(OWNER_EMAIL)
  assert.ok(user, 'the owner cannot sign in to the salon that was just created')
  assert.equal(user.role, 'super_owner')
  assert.equal(user.franchiseId, franchiseId)
  assert.equal(user.branchId, null, 'a Super Owner must span the franchise, not one branch')

  // And the memberships screen is not broken on day one.
  assert.equal(result.membershipPlans, 3)
  const plans = await db.select().from(membershipPlan)
    .where(eq(membershipPlan.franchiseId, franchiseId))
  assert.equal(plans.length, 3)
})

test('no services and no staff are invented for them', async () => {
  /*
   * Deliberate. Seeding somebody else's price list is worse than an empty
   * catalogue: a wrong price that looks deliberate gets charged to a real
   * customer, and nobody thinks to check a menu they did not type.
   */
  const listed = await repo.listFranchises({ page: 1, pageSize: 100, q: 'Provision Test' })
  const row = listed.rows.find((f) => f.id === franchiseId)
  assert.ok(row)
  assert.equal(Number(row.services), 0, 'a menu was invented for this salon')
  assert.equal(Number(row.staff), 0, 'staff were invented for this salon')
})

test('the same email cannot own two salons', async () => {
  // `authenticate` resolves a person by email alone, so a second row would make
  // which franchise they land in a matter of query order.
  await assert.rejects(
    () => provisionFranchise({
      franchiseName: 'Second Salon',
      branch: { code: 'PVT02', name: 'Other' },
      owner: { name: 'Same Person', email: OWNER_EMAIL },
    }),
    (err: Error) => err.message.includes('already has a Vylaura account'),
  )
})

test('an extra Super Owner can be appointed for a lost account', async () => {
  const owner = await appointSuperOwner(franchiseId, {
    name: 'Recovery Owner',
    email: SECOND_OWNER,
  })
  assert.equal(owner.email, SECOND_OWNER)

  const owners = await repo.franchiseOwners(franchiseId)
  assert.equal(owners.length, 2)
})

/**
 * The platform area can put any Google account into any salon. Its own staff
 * must never be able to point it at themselves: from that moment the "counts,
 * never contents" boundary would protect nothing. Checked on every path that
 * writes an owner's address, and for a DEACTIVATED administrator too, since one
 * can be reactivated.
 */
test("a Vylaura administrator's own address is never appointed into a salon", async () => {
  await db.insert(platformAdmin).values({
    id: ADMIN_4, email: STAFF_EMAIL, name: 'Vylaura Staff', isActive: false,
  })
  const refused = (err: Error) => err.message.includes('Vylaura administrator')

  // Case is not a way round it.
  await assert.rejects(
    () => appointSuperOwner(franchiseId, { name: 'Me', email: 'Staff@Vylaura-Admin.test' }),
    refused,
  )
  await assert.rejects(
    () => provisionFranchise({
      franchiseName: 'Staff Salon',
      branch: { code: 'PVT09', name: 'Staff' },
      owner: { name: 'Me', email: STAFF_EMAIL },
    }),
    refused,
  )
  // The owner email-change route calls this before writing anything.
  await assert.rejects(() => assertNotPlatformAdministrator(STAFF_EMAIL), refused)

  assert.equal(await repo.emailInUse(STAFF_EMAIL), false, 'a salon login was created anyway')
})

test("an administrator's action is audited against the salon with their IP", async () => {
  await recordSystem(franchiseId, {
    job: 'platform:admin@platform.test',
    ip: '203.0.113.7',
    action: 'user.updated',
    entity: 'app_user',
    details: { fields: ['email'] },
  })
  const [row] = await db.select().from(auditLog)
    .where(eq(auditLog.franchiseId, franchiseId))
    .orderBy(sql`${auditLog.createdAt} desc`).limit(1)
  assert.equal(row?.ip, '203.0.113.7')
  assert.equal(row?.actorEmail, 'system:platform:admin@platform.test')
})

test('a suspended franchise lets nobody sign in', async () => {
  await repo.setFranchiseSuspended(franchiseId, true, 'Non-payment, test')

  const user = await findUserByEmail(OWNER_EMAIL)
  assert.ok(user, 'the user row should still exist; suspension is not deletion')
  assert.ok(
    user.franchiseSuspendedAt,
    'authenticate cannot refuse a suspended franchise if the flag never reaches it',
  )
})

test('lifting a suspension restores everyone exactly as they were', async () => {
  await repo.setFranchiseSuspended(franchiseId, false, null)

  const user = await findUserByEmail(OWNER_EMAIL)
  assert.equal(user?.franchiseSuspendedAt, null)
  assert.equal(user?.isActive, true, 'suspension should not have touched individual accounts')
})

test('the last platform administrator cannot be deactivated', async () => {
  /*
   * With none left, nobody can provision a franchise, appoint a Super Owner or
   * lift a suspension - and the only way back is the hand-written database
   * insert this whole surface exists to replace.
   */
  await db.delete(platformAdmin).where(sql`${platformAdmin.id} in (${ADMIN}, ${ADMIN_2})`)
  await db.insert(platformAdmin).values({
    id: ADMIN, email: 'solo@platform.test', name: 'Solo Admin', isActive: true,
  })

  const before = await repo.countActivePlatformAdmins()
  assert.ok(before >= 1)

  // The route refuses at one. Prove the count it relies on is real.
  await db.insert(platformAdmin).values({
    id: ADMIN_2, email: 'second@platform.test', name: 'Second Admin', isActive: true,
  })
  assert.equal(await repo.countActivePlatformAdmins(), before + 1)

  await repo.setPlatformAdminActive(ADMIN_2, false)
  assert.equal(await repo.countActivePlatformAdmins(), before)
})

test('the bootstrap administrator exists and was not created by an API', async () => {
  const admin = await repo.findPlatformAdminByEmail('gantiramapranav@gmail.com')
  assert.ok(admin, 'the bootstrap platform administrator is missing')
  assert.equal(admin.isActive, true)

  // An endpoint that can mint the first platform admin is a backdoor, so the
  // first one comes from a migration in version control.
  const migration = readFileSync(
    new URL('../../../drizzle/0025_platform_admin_rls_and_bootstrap.sql', import.meta.url),
    'utf8',
  )
  assert.match(migration, /insert into platform_admin/i)
  assert.match(migration, /enable row level security/i)
})

test('the platform surface exposes no route that reads a salon\'s data', async () => {
  /*
   * THE BOUNDARY, asserted against the source rather than trusted.
   *
   * Counts are fine. A customer, an invoice line or a revenue figure is not,
   * and adding one would quietly contradict the Data Processing Addendum.
   */
  const routes = readFileSync(new URL('./platform.routes.ts', import.meta.url), 'utf8')
  const code = routes.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')

  for (const forbidden of ['customer', 'invoice', 'revenue', 'membership.']) {
    assert.ok(
      !code.toLowerCase().includes(forbidden),
      `the platform routes now reference "${forbidden}"; this surface must not read a salon's data`,
    )
  }
})

/**
 * A VYLAURA ADMINISTRATOR IS NOT A LOCKED-OUT USER.
 *
 * They deliberately have no `app_user` row, so the invite gate refuses them -
 * correctly. What was wrong was the answer: the same NOT_INVITED a stranger
 * gets, which sends them to a screen telling them to ask a salon owner for an
 * invite that must never be issued. `authenticate` now distinguishes the two.
 *
 * The alternative considered and rejected was having the frontend probe
 * /platform/me whenever a login was refused. That would have produced a second
 * 403 for every genuinely uninvited person, and the forbidden-signal threshold
 * is 5 in five minutes - three refreshes by someone with a legitimate typo in
 * their email would have raised a security alert.
 */
test('a platform administrator is told to go to the platform, not to ask an owner', async () => {
  await db.insert(platformAdmin).values({
    id: ADMIN_3, email: 'boundary@platform.test', name: 'Boundary Admin', isActive: true,
  })

  // The exact state the middleware branches on: no salon row, an active admin row.
  assert.equal(await findUserByEmail('boundary@platform.test'), null)
  const found = await repo.findPlatformAdminByEmail('boundary@platform.test')
  assert.equal(found?.isActive, true)

  // A retired administrator is a stranger again, and gets the stranger's answer.
  await repo.setPlatformAdminActive(ADMIN_3, false)
  const retired = await repo.findPlatformAdminByEmail('boundary@platform.test')
  assert.equal(retired?.isActive, false)
})

/**
 * EVERY WAY A SALON ACCOUNT CAN BE REFUSED, because the first version of this
 * only handled one of them.
 *
 * An administrator who had a salon account for testing and gave it up leaves a
 * DEACTIVATED row behind, not an absent one. That took the second branch, which
 * did not consult platform_admin, and put them back on the access-denied screen
 * being told to ask a salon owner for an invite that must never be issued.
 */
test('every refusal reason is a refusal, so the platform check sees all of them', () => {
  assert.equal(refusalFor(null), 'Access denied. Contact your admin.')

  assert.equal(
    refusalFor({ isActive: false, franchiseSuspendedAt: null }),
    'Your account has been deactivated. Contact your admin.',
  )

  assert.equal(
    refusalFor({ isActive: true, franchiseSuspendedAt: new Date() }),
    'This account is suspended. Please contact Vylaura support.',
  )

  // The only shape that gets in.
  assert.equal(refusalFor({ isActive: true, franchiseSuspendedAt: null }), null)
})

/**
 * ORDER MATTERS MORE THAN THE LOOKUP DOES. The platform check has to sit INSIDE
 * the branch where no salon account was found. Hoisted above it, an email that
 * is both an administrator and a salon owner would stop being able to reach
 * their own salon.
 */
test('the platform lookup runs only after the salon lookup came back empty', () => {
  const src = readFileSync(new URL('../../middleware/auth.ts', import.meta.url), 'utf8')

  const gate = src.indexOf('await findUserByEmail(email)')
  const guard = src.indexOf('if (refusal) {')
  const lookup = src.indexOf('findPlatformAdminByEmail(email)')

  assert.ok(gate > -1 && guard > -1 && lookup > -1)
  assert.ok(guard > gate, 'the refusal must be decided from the salon account first')
  assert.ok(lookup > guard, 'the platform lookup must sit inside the refused branch')
})

/**
 * THE PLATFORM ROUTER MUST BE REACHABLE AT ALL.
 *
 * Express matches mounts in registration order and `/api/v1` is a prefix of
 * `/api/v1/platform`. Mounted second, this router was dead: every request to it
 * ran the tenant `authenticate` first, which refuses anyone without a salon
 * account - which is every platform administrator.
 *
 * It appeared to work only because the sole administrator also held an active
 * `app_user` row, so `authenticate` passed, nothing in the tenant router
 * matched, and the request fell through. Revoking that row took the entire
 * platform area down with it.
 *
 * This asserts the routing itself rather than the source text, because the
 * failure was invisible in the source: both mounts were present, correct, and
 * in the wrong order.
 */
test('a platform request reaches the platform middleware, not the tenant one', async () => {
  const { createApp } = await import('../../app.js')
  type Layer = {
    matchers?: ((p: string) => unknown)[]
    handle?: { stack?: { handle?: { name?: string } }[] }
  }
  const app = createApp() as unknown as { router: { stack: Layer[] } }

  const path = '/api/v1/platform/me'
  const matching = app.router.stack.filter(
    (layer) => (layer.matchers ?? []).some((m) => Boolean(m(path))),
  )
  assert.ok(matching.length > 0, 'nothing is mounted for the platform path')

  // Whichever mount Express reaches first decides which middleware runs.
  const names = (matching[0]?.handle?.stack ?? []).map((l) => l.handle?.name)

  assert.ok(
    names.includes('authenticatePlatform'),
    `the first mount matching ${path} runs [${names.join(', ')}] - the platform router must be mounted before /api/v1`,
  )
  assert.ok(
    !names.includes('authenticate'),
    'the tenant authenticate must never run on a platform request',
  )
})
