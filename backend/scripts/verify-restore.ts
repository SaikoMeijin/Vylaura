import 'dotenv/config'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import postgres from 'postgres'
import { TABLES_IN_FK_ORDER, type BackupFile } from '../src/jobs/backup.js'
import { checkRestoreTarget, toParam } from '../src/jobs/restore-verify.js'

/**
 * RESTORE REHEARSAL.
 *
 * A backup is not a backup until it has been restored. This takes a real
 * backup file, rebuilds it into a SCRATCH database, and checks that what came
 * out is what went in.
 *
 * Two faults surfaced the first time it ran, both of which had been shipping
 * silently for months:
 *   - three tables were missing from the backup entirely, including the
 *     membership redemption ledger;
 *   - `membership` was listed before `invoice`, so a restore died on a foreign
 *     key violation at the first membership ever sold on a bill.
 *
 * Neither was visible from the backup side. The job ran, the file was written,
 * the log line said it worked.
 *
 *   npm run db:verify-restore -- --file ./backup.json.gz
 *
 * Run it quarterly and after any migration that adds a table. `backup.test.ts`
 * now catches the two specific faults above on every test run; this catches the
 * ones nobody has thought of yet, because it actually performs the restore.
 *
 * REQUIRES `RESTORE_DATABASE_URL` pointing at a throwaway database. The guards
 * below refuse to run against anything that looks like production, and they run
 * before a single statement is issued.
 */

const args = process.argv.slice(2)
const fileArg = args.indexOf('--file')
const backupPath = fileArg >= 0 ? args[fileArg + 1] : undefined
const target = process.env.RESTORE_DATABASE_URL

function fail(message: string): never {
  console.error(`\n  ${message}\n`)
  process.exit(1)
}

/**
 * The guard and the type coercion live in `src/jobs/restore-verify.ts` so they
 * can be tested. They are the parts where a bug is either catastrophic (a
 * rehearsal aimed at production, which truncates every table) or silent (a
 * value restored as the wrong type). Everything left in this file is plumbing.
 */

type Column = { name: string; udt: string }

/** Every check below is a `count(*)`, and `noUncheckedIndexedAccess` makes [0] optional. */
const countOf = (rows: readonly { n: number }[]) => rows[0]?.n ?? 0

const SETUP = [
  '',
  '  Set RESTORE_DATABASE_URL to a THROWAWAY database before running this.',
  '  It must differ from DATABASE_URL and DIRECT_URL, and its name must contain',
  '  one of: scratch, restore, test, tmp, temp, verify, staging.',
  '',
  '  A local container is the usual choice:',
  '    docker run -d --name vylaura-restore -e POSTGRES_PASSWORD=x -p 5433:5432 postgres:16',
  '    docker exec vylaura-restore createdb -U postgres vylaura_restore_test',
  '    RESTORE_DATABASE_URL=postgresql://postgres:x@localhost:5433/vylaura_restore_test',
].join('\n')

async function main() {
  const guard = checkRestoreTarget(target, [process.env.DATABASE_URL, process.env.DIRECT_URL])
  if (!guard.ok) fail(`${guard.reason}\n${SETUP}`)

  if (!backupPath) {
    fail('Pass a backup file:  npm run db:verify-restore -- --file ./backup.json.gz')
  }

  const raw = readFileSync(backupPath)
  const backup: BackupFile = backupPath.endsWith('.gz')
    ? JSON.parse(gunzipSync(raw).toString())
    : JSON.parse(raw.toString())

  console.log(`\n  target : ${guard.host}/${guard.database}  (scratch)`)
  console.log(`  backup : ${backupPath}`)
  console.log(`  taken  : ${backup.takenAt}\n`)

  const sql = postgres(target!, { max: 1, onnotice: () => {} })
  let failures = 0
  const check = (ok: boolean, label: string, detail = '') => {
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`)
    if (!ok) failures += 1
  }

  try {
    // ---- 1. the schema arrived before the data -------------------------
    const tableCount = countOf(await sql<{ n: number }[]>`
      select count(*)::int n from information_schema.tables
       where table_schema = 'public' and table_type = 'BASE TABLE'
    `)
    if (tableCount === 0) {
      fail(
        'The scratch database is empty. Apply the schema to it first:\n'
        + `    DATABASE_URL=${target} DIRECT_URL=${target} npm run db:migrate`,
      )
    }
    check(
      tableCount >= TABLES_IN_FK_ORDER.length,
      'schema applied',
      `${tableCount} tables`,
    )

    // Migrations carry more than tables. If the custom SQL did not replay, a
    // restored database looks right and cannot issue an invoice number.
    const hasFn = countOf(await sql<{ n: number }[]>`
      select count(*)::int n from pg_proc where proname = 'next_invoice_number'
    `)
    check(hasFn > 0, 'next_invoice_number() exists')

    const constraints = countOf(await sql<{ n: number }[]>`
      select count(*)::int n from pg_constraint
       where conname in ('customer_phone_format', 'invoice_item_one_ref',
                         'invoice_item_product_no_commission', 'invoice_void_fields')
    `)
    check(constraints === 4, 'CHECK constraints replayed', `${constraints} / 4`)

    // ---- 2. the import, in foreign-key order ----------------------------
    const columnRows = await sql<{ table_name: string; column_name: string; udt_name: string }[]>`
      select table_name, column_name, udt_name
        from information_schema.columns
       where table_schema = 'public'
       order by ordinal_position
    `
    const columnsByTable = new Map<string, Column[]>()
    for (const r of columnRows) {
      const list = columnsByTable.get(r.table_name) ?? []
      list.push({ name: r.column_name, udt: r.udt_name })
      columnsByTable.set(r.table_name, list)
    }

    console.log('\n  restoring...')
    await sql.begin(async (tx) => {
      // Children before parents on the way out, parents before children on the
      // way in. Same list, read in both directions.
      for (const table of [...TABLES_IN_FK_ORDER].reverse()) {
        await tx.unsafe(`delete from "${table}"`)
      }

      for (const table of TABLES_IN_FK_ORDER) {
        const rows = (backup.tables[table] ?? []) as Record<string, unknown>[]
        if (rows.length === 0) continue

        const columns = (columnsByTable.get(table) ?? [])
          // Only columns the backup actually carries. A column added by a
          // migration after this file was written takes its default.
          .filter((c) => Object.prototype.hasOwnProperty.call(rows[0], c.name))
        if (columns.length === 0) continue

        const names = columns.map((c) => `"${c.name}"`).join(', ')

        // Postgres caps a statement at 65535 parameters. Chunk well under it.
        const perRow = columns.length
        const chunkSize = Math.max(1, Math.floor(20_000 / perRow))

        for (let start = 0; start < rows.length; start += chunkSize) {
          const chunk = rows.slice(start, start + chunkSize)
          const params: (string | null)[] = []
          const tuples = chunk.map((row) => {
            const placeholders = columns.map((c) => {
              params.push(toParam(row[c.name], c.udt))
              return `$${params.length}::"${c.udt}"`
            })
            return `(${placeholders.join(', ')})`
          })
          // Table and column names come from the frozen list and from
          // information_schema, never from the backup file.
          await tx.unsafe(
            `insert into "${table}" (${names}) values ${tuples.join(', ')}`,
            params,
          )
        }
      }
    })
    console.log('  restored.\n')

    // ---- 3. every row came back -----------------------------------------
    let rowsChecked = 0
    for (const table of TABLES_IN_FK_ORDER) {
      const expected = backup.counts[table] ?? 0
      const result = await sql.unsafe<{ n: number }[]>(`select count(*)::int n from "${table}"`)
      const got = result[0]?.n ?? 0
      rowsChecked += got
      check(got === expected, `rows: ${table}`, `${got} / ${expected}`)
    }

    // ---- 4. the relationships survived -----------------------------------
    // Postgres validated every foreign key on the way in, so reaching this
    // point already proves the order was right. These re-check the joins the
    // money depends on, because a silently empty table passes a FK check.
    const orphanLines = countOf(await sql<{ n: number }[]>`
      select count(*)::int n from invoice_item i
       left join invoice v on v.id = i.invoice_id where v.id is null
    `)
    check(orphanLines === 0, 'no invoice line without its bill')

    const orphanRedemptions = countOf(await sql<{ n: number }[]>`
      select count(*)::int n from membership_redemption r
       left join membership m on m.id = r.membership_id where m.id is null
    `)
    check(orphanRedemptions === 0, 'no redemption without its membership')

    /*
     * ---- 5. the money still adds up --------------------------------------
     *
     * Line totals sum to `total_amount`, not to `subtotal`: subtotal is the
     * gross before benefits and discounts, and the pricing engine allocates the
     * discount across lines by largest remainder precisely so this holds to the
     * paise. A restore that dropped or duplicated lines shows up here even when
     * every foreign key is intact.
     */
    const mismatched = countOf(await sql<{ n: number }[]>`
      select count(*)::int n from (
        select v.id from invoice v
          join invoice_item i on i.invoice_id = v.id
         where v.status = 'completed'
         group by v.id, v.total_amount
        having round(sum(i.line_total), 2) <> round(v.total_amount, 2)
      ) bad
    `)
    check(mismatched === 0, 'every completed bill still adds up')

    // ---- 6. tenants did not blur -----------------------------------------
    const crossTenant = countOf(await sql<{ n: number }[]>`
      select count(*)::int n from invoice v
        join branch b on b.id = v.branch_id
       where b.franchise_id <> v.franchise_id
    `)
    check(crossTenant === 0, 'no bill sits under another franchise\'s branch')

    console.log(
      failures === 0
        ? `\n  RESTORE VERIFIED. ${rowsChecked} rows, every check passed.\n`
        : `\n  RESTORE FAILED: ${failures} check(s) did not pass.\n`,
    )
    await sql.end()
    process.exit(failures === 0 ? 0 : 1)
  } catch (err) {
    console.error('\n  restore failed:', err)
    await sql.end()
    process.exit(1)
  }
}

main()
