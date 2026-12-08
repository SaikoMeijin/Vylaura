import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkRestoreTarget, toParam } from './restore-verify.js'

/**
 * THE GUARD ON THE RESTORE REHEARSAL.
 *
 * `verify-restore` truncates every table before importing, so if this guard
 * ever says yes to a production connection string it destroys the business.
 * It is the one piece of this codebase where a false negative is survivable
 * and a false positive is not, so the tests below are weighted accordingly:
 * most of them assert that it REFUSES.
 */

const PROD_POOLER = 'postgresql://postgres.abc:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres'
const PROD_DIRECT = 'postgresql://postgres:pw@db.abcdefgh.supabase.co:5432/postgres'
const LIVE = [PROD_POOLER, PROD_DIRECT] as const

test('it refuses the exact production connection string', () => {
  const r = checkRestoreTarget(PROD_POOLER, LIVE)
  assert.equal(r.ok, false)
  assert.match(r.ok === false ? r.reason : '', /production database/)
})

test('it refuses the direct connection as well as the pooler', () => {
  assert.equal(checkRestoreTarget(PROD_DIRECT, LIVE).ok, false)
})

test('it refuses the same host and database reached on a different port', () => {
  /*
   * This is the case that would actually happen. Supabase publishes one
   * database on two ports, so a copied string with the port changed looks
   * different, compares unequal, and is the same data.
   */
  const sameDbOtherPort = 'postgresql://postgres:pw@db.abcdefgh.supabase.co:6543/postgres'
  const r = checkRestoreTarget(sameDbOtherPort, LIVE)
  assert.equal(r.ok, false)
  assert.match(r.ok === false ? r.reason : '', /same host and database/)
})

test('it refuses the same host and database with different credentials', () => {
  const otherUser = 'postgresql://readonly:different@db.abcdefgh.supabase.co:5432/postgres'
  assert.equal(checkRestoreTarget(otherUser, LIVE).ok, false)
})

test('it refuses a database not named as disposable, even on another host', () => {
  const r = checkRestoreTarget('postgresql://postgres:pw@localhost:5433/postgres', LIVE)
  assert.equal(r.ok, false)
  assert.match(r.ok === false ? r.reason : '', /disposable/)
})

test('it refuses when the variable is unset', () => {
  assert.equal(checkRestoreTarget(undefined, LIVE).ok, false)
  assert.equal(checkRestoreTarget('', LIVE).ok, false)
})

test('it refuses a connection string it cannot parse', () => {
  assert.equal(checkRestoreTarget('not a url', LIVE).ok, false)
})

test('it refuses when a production URL cannot be parsed', () => {
  /*
   * An unreadable production URL cannot be compared against, so production
   * cannot be ruled out. Failing open here would mean a malformed .env silently
   * disarms the guard, which is the worst possible time for it to be off.
   */
  const r = checkRestoreTarget(
    'postgresql://postgres:x@localhost:5433/vylaura_restore_test',
    ['postgresql://postgres:x@localhost:5433/vylaura_restore_test', 'garbage'],
  )
  assert.equal(r.ok, false)
})

test('it refuses a URL that names no database', () => {
  assert.equal(checkRestoreTarget('postgresql://postgres:pw@localhost:5433', LIVE).ok, false)
})

test('it allows a clearly disposable local database', () => {
  const r = checkRestoreTarget(
    'postgresql://postgres:x@localhost:5433/vylaura_restore_test',
    LIVE,
  )
  assert.equal(r.ok, true)
  assert.equal(r.ok === true ? r.database : '', 'vylaura_restore_test')
  assert.equal(r.ok === true ? r.host : '', 'localhost')
})

test('it still applies the name rule when no production URL is configured', () => {
  // A machine with no .env is not a machine where the guard should relax.
  assert.equal(checkRestoreTarget('postgresql://p:x@localhost:5433/postgres', []).ok, false)
  assert.equal(checkRestoreTarget('postgresql://p:x@localhost:5433/scratch', []).ok, true)
})

/**
 * TYPE COERCION.
 *
 * A backup goes through JSON, which loses every Postgres type. These are the
 * conversions that put them back. A bug here does not fail - it writes a
 * plausible wrong value and reports success.
 */

test('null and undefined stay null', () => {
  assert.equal(toParam(null, 'text'), null)
  assert.equal(toParam(undefined, 'text'), null)
})

test('an int array becomes a Postgres array literal, not JSON', () => {
  // discount_rule.days_of_week is the only array column in the schema.
  assert.equal(toParam([1, 2, 3], '_int4'), '{1,2,3}')
  assert.equal(toParam([], '_int4'), '{}')
  assert.equal(toParam([1, null, 3], '_int4'), '{1,NULL,3}')
})

test('a JSON array in a jsonb column stays JSON', () => {
  // The leading underscore is the only thing separating these two cases.
  assert.equal(toParam([1, 2, 3], 'jsonb'), '[1,2,3]')
})

test('a jsonb object is serialised, not stringified as [object Object]', () => {
  const breakdown = { applied: [{ name: 'Off-peak', percentOff: '15.00' }], removed: [] }
  assert.equal(toParam(breakdown, 'jsonb'), JSON.stringify(breakdown))
})

test('numeric money keeps its exact string form', () => {
  // The whole money convention depends on this never becoming a float.
  assert.equal(toParam('425.00', 'numeric'), '425.00')
  assert.equal(toParam('0.00', 'numeric'), '0.00')
})

test('booleans and numbers become the text Postgres expects', () => {
  assert.equal(toParam(true, 'bool'), 'true')
  assert.equal(toParam(false, 'bool'), 'false')
  assert.equal(toParam(0, 'int4'), '0')
})

test('an enum value passes through untouched', () => {
  assert.equal(toParam('super_owner', 'user_role'), 'super_owner')
})

test('a timestamp survives as an ISO string', () => {
  const d = new Date('2026-03-01T10:30:00.000Z')
  assert.equal(toParam(d, 'timestamptz'), '2026-03-01T10:30:00.000Z')
  assert.equal(toParam('2026-03-01T10:30:00.000Z', 'timestamptz'), '2026-03-01T10:30:00.000Z')
})
