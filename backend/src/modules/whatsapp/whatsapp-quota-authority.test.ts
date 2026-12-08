import { readFileSync } from 'node:fs'
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { eq } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import { branch, franchise } from '../../db/schema/index.js'
import type { BranchSettings } from '../../db/schema/core.js'
import { settingsSchema } from '../branch/branch.routes.js'
import { branchWhatsappQuotas, setBranchWhatsappQuota } from '../platform/platform.repo.js'

/**
 * WHO MAY RAISE THE WHATSAPP MARKETING ALLOWANCE.
 *
 * Marketing messages cost real money at Meta and are billed on to the salon
 * beyond the included allowance. The cap used to sit among the branch settings
 * a salon edits itself, validated up to 100,000 - so the party paying the
 * overage could raise their own ceiling. That is not a limit.
 *
 * The whole commercial control is the ABSENCE of one key from one Zod schema,
 * and that is exactly the kind of thing a future refactor restores by accident
 * while tidying a settings type up against the stored shape. These tests exist
 * to make that a red build rather than a silent invoice.
 */

const F = '00000000-0000-4000-e200-00000000a001'
const F_OTHER = '00000000-0000-4000-e200-00000000a002'
const B = '00000000-0000-4000-e200-00000000a011'

/** Everything a salon legitimately owns, to prove a quota write does not eat it. */
const SALON_OWNED: BranchSettings = {
  monthlyRevenueGoal: 750_000,
  lowStockThresholdDefault: 7,
  whatsappMonthlyMarketingCap: 300,
  operatingHours: { open: '09:30', close: '21:00' },
  logoUrl: 'https://example.test/logo.png',
}

async function cleanup() {
  await db.delete(branch).where(eq(branch.franchiseId, F))
  await db.delete(franchise).where(eq(franchise.id, F))
  await db.delete(franchise).where(eq(franchise.id, F_OTHER))
}

before(async () => {
  await cleanup()
  await db.insert(franchise).values([
    { id: F, name: 'Quota Test Salon' },
    { id: F_OTHER, name: 'Someone Else' },
  ])
  await db.insert(branch).values({
    id: B, franchiseId: F, code: 'QT01', name: 'Quota Branch', settings: SALON_OWNED,
  })
})

after(async () => {
  await cleanup()
  await closeDb()
})

// --------------------------------------------------------------- the control

test('a salon cannot set its own marketing cap: the key is stripped, not refused', () => {
  const parsed = settingsSchema.parse({
    monthlyRevenueGoal: 500_000,
    whatsappMonthlyMarketingCap: 100_000,
  })

  /*
   * STRIPPED, not rejected. A stale browser tab mid-deploy still sending the
   * key should quietly fail to change the cap, not lose an otherwise valid
   * save of the revenue goal alongside it.
   */
  assert.ok(
    !('whatsappMonthlyMarketingCap' in parsed),
    'the owner-editable branch settings accepted a marketing cap; the salon can '
    + 'now raise the ceiling on messages it pays the overage for',
  )
  assert.equal(parsed.monthlyRevenueGoal, 500_000, 'the rest of the save must survive')
})

test('the cap is absent from the owner-editable schema in source', () => {
  /*
   * Asserted against the source as well as the behaviour, because a future
   * edit could add the key back with a `.optional()` that still parses away in
   * some paths. Comments are stripped first - this file and that one both
   * discuss the key by name, and they should be able to.
   */
  const src = readFileSync(
    new URL('../branch/branch.routes.ts', import.meta.url), 'utf8',
  )
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  const schemaBlock = code.slice(
    code.indexOf('export const settingsSchema'),
    code.indexOf('const createBranchSchema'),
  )

  assert.ok(
    !schemaBlock.includes('whatsappMonthlyMarketingCap'),
    'whatsappMonthlyMarketingCap is back in the settings a salon edits itself. '
    + 'It belongs on the platform admin surface only - see '
    + 'modules/platform/platform.routes.ts.',
  )
})

// ------------------------------------------------------ the platform-side write

test('setting a quota merges, and does not wipe what the salon owns', async () => {
  const row = await setBranchWhatsappQuota(F, B, 2000)
  assert.equal(row?.quota, 2000)

  const [after_] = await db.select().from(branch).where(eq(branch.id, B))
  const s = after_!.settings

  assert.equal(s.whatsappMonthlyMarketingCap, 2000)
  /*
   * A replace would have taken the opening hours, goal and logo with it as a
   * side effect of a billing decision, and nothing on screen would have said
   * why they vanished.
   */
  assert.equal(s.monthlyRevenueGoal, 750_000, 'revenue goal was wiped by a quota change')
  assert.equal(s.lowStockThresholdDefault, 7, 'low stock threshold was wiped')
  assert.deepEqual(s.operatingHours, { open: '09:30', close: '21:00' }, 'hours were wiped')
  assert.equal(s.logoUrl, 'https://example.test/logo.png', 'logo was wiped')
})

test('zero is allowed - no marketing at all is a real state', async () => {
  const row = await setBranchWhatsappQuota(F, B, 0)
  assert.equal(row?.quota, 0)

  const [after_] = await db.select().from(branch).where(eq(branch.id, B))
  assert.equal(after_!.settings.whatsappMonthlyMarketingCap, 0)
})

test('a quota write is scoped by franchise as well as branch', async () => {
  await setBranchWhatsappQuota(F, B, 500)

  // The right branch id, the wrong franchise. Must match nothing.
  const row = await setBranchWhatsappQuota(F_OTHER, B, 99_999)
  assert.equal(row, null, 'a branch id under the wrong franchise was writable')

  const [untouched] = await db.select().from(branch).where(eq(branch.id, B))
  assert.equal(
    untouched!.settings.whatsappMonthlyMarketingCap, 500,
    'a mistyped franchise id changed another salon\'s ceiling',
  )
})

test('quota and usage are reported together, per branch', async () => {
  await setBranchWhatsappQuota(F, B, 750)

  const rows = await branchWhatsappQuotas(F, new Date('2020-01-01T00:00:00.000Z'))
  const mine = rows.find((r) => r.id === B)

  assert.ok(mine, 'the branch is missing from the quota list')
  assert.equal(mine.quota, 750)
  /*
   * Zero rather than undefined. A branch that has sent nothing must still
   * appear with a usage of 0 - dropping it would hide exactly the branch an
   * administrator is looking for when a salon says marketing is not working.
   */
  assert.equal(typeof mine.used, 'number', 'usage must always be a number')
  assert.ok(mine.used >= 0)
})

test('a branch with no cap stored falls back to the included allowance', async () => {
  await db.update(branch)
    .set({ settings: { monthlyRevenueGoal: 1, lowStockThresholdDefault: 1, operatingHours: { open: '10:00', close: '20:00' } } as BranchSettings })
    .where(eq(branch.id, B))

  const rows = await branchWhatsappQuotas(F, new Date('2020-01-01T00:00:00.000Z'))
  assert.equal(rows.find((r) => r.id === B)?.quota, 300)
})
