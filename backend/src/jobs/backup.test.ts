import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { sql } from 'drizzle-orm'
import { closeDb, db } from '../db/client.js'
import { TABLES_IN_FK_ORDER, createBackup, parseBackup } from './backup.js'

/**
 * THE BACKUP COVERS EVERY TABLE.
 *
 * This exists because it once did not. `membership_redemption`,
 * `whatsapp_campaign` and `audit_log` had all drifted off the list, and
 * nothing about that was visible: the nightly job ran, the file was written,
 * the log line said it had worked. Only restoring it would have shown that
 * the membership ledger was gone - and with it, every member's spent benefits
 * silently restored and the reversal a void depends on broken.
 *
 * A comment asking the next developer to remember would not have helped. This
 * compares the list against the live schema and fails when they disagree.
 */

/** Written by drizzle-kit, not part of the application data. */
const NOT_APPLICATION_DATA = new Set(['__drizzle_migrations'])

test('the backup list names every table in the database', async () => {
  const rows = await db.execute<{ table_name: string }>(sql`
    select table_name from information_schema.tables
     where table_schema = 'public' and table_type = 'BASE TABLE'
     order by table_name
  `)

  const inDatabase = (rows as unknown as { table_name: string }[])
    .map((r) => r.table_name)
    .filter((t) => !NOT_APPLICATION_DATA.has(t))

  const inBackup = new Set<string>(TABLES_IN_FK_ORDER as readonly string[])

  const missing = inDatabase.filter((t) => !inBackup.has(t))
  assert.deepEqual(
    missing, [],
    `these tables exist but would NOT be backed up: ${missing.join(', ')}. `
    + 'Add them to TABLES_IN_FK_ORDER, after the tables they reference.',
  )

  const stale = [...inBackup].filter((t) => !inDatabase.includes(t))
  assert.deepEqual(
    stale, [],
    `the backup names tables that no longer exist: ${stale.join(', ')}`,
  )
})

test('the backup list is in a valid foreign-key order', async () => {
  // Every FK inside the public schema, as (child table -> parent table).
  const rows = await db.execute<{ child: string; parent: string }>(sql`
    select
      child.relname  as child,
      parent.relname as parent
    from pg_constraint c
    join pg_class  child  on child.oid  = c.conrelid
    join pg_class  parent on parent.oid = c.confrelid
    join pg_namespace n   on n.oid      = child.relnamespace
    where c.contype = 'f' and n.nspname = 'public'
  `)

  const order = new Map(
    (TABLES_IN_FK_ORDER as readonly string[]).map((t, i) => [t, i]),
  )

  for (const { child, parent } of rows as unknown as { child: string; parent: string }[]) {
    // A self-reference is fine: the rows go in together.
    if (child === parent) continue

    const childAt = order.get(child)
    const parentAt = order.get(parent)
    if (childAt === undefined || parentAt === undefined) continue

    assert.ok(
      parentAt < childAt,
      `restore would fail: "${child}" is inserted before "${parent}", which it references`,
    )
  }
})

test('a backup round-trips through gzip with every table present', async () => {
  const { json, gzipped } = await createBackup()

  assert.equal(json.version, 1)
  assert.ok(gzipped.length > 0, 'the backup compressed to nothing')

  const parsed = parseBackup(gzipped)
  assert.equal(parsed.takenAt, json.takenAt)

  for (const table of TABLES_IN_FK_ORDER) {
    assert.ok(
      Object.prototype.hasOwnProperty.call(parsed.tables, table),
      `"${table}" is missing from the restored file`,
    )
    assert.equal(
      parsed.counts[table], json.counts[table],
      `row count for "${table}" did not survive the round trip`,
    )
  }
})

after(async () => {
  await closeDb()
})
