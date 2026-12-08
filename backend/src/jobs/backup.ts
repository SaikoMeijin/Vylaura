import { gzipSync, gunzipSync } from 'node:zlib'
import { sql } from 'drizzle-orm'
import { db } from '../db/client.js'
import { env } from '../config/env.js'
import { logger } from '../lib/logger.js'

/**
 * Logical backup of every application table.
 *
 * WHY NOT pg_dump: the binary is not guaranteed to exist on Railway's build
 * image, and a nightly backup that silently fails to run is worse than no
 * backup - you find out when you need it. This uses only the database
 * connection the app already has, so it runs anywhere the app runs.
 *
 * WHAT IT DOES NOT COVER: this is a DATA backup. The schema lives in
 * drizzle/ and is reproduced by `npm run db:migrate`. A full restore is
 * therefore: fresh database -> migrate -> import. Both halves are needed, and
 * both are in version control or in the backup file.
 *
 * This is a stopgap. Supabase Pro gives daily backups plus point-in-time
 * recovery, which can rewind to the minute before a bad migration. This cannot
 * - the most you can lose is everything since the last nightly run.
 */

/**
 * Insert order. Parents before children, because a restore replays these in
 * sequence and a foreign key cannot point at a row that does not exist yet.
 *
 * THIS LIST MUST NAME EVERY TABLE. A table missing from it is not backed up,
 * and nothing about that is visible: the job succeeds, the file is written,
 * the log line says it worked. Three tables had drifted off it before a
 * restore rehearsal found them. `backup.test.ts` now compares this list
 * against the live schema and fails when they disagree, so the next table
 * added cannot go missing the same way.
 */
export const TABLES_IN_FK_ORDER = [
  /**
   * Vylaura's own administrators. References nothing, so it goes first and
   * could go anywhere - but losing it would mean nobody can provision a new
   * franchise after a restore.
   */
  'platform_admin',
  'franchise',
  'branch',
  'app_user',
  'staff',
  'customer',
  'service_category',
  'service',
  'service_combo',
  'service_combo_item',
  'discount_rule',
  'product',
  'inventory_item',
  'membership_plan',
  'invoice',
  'invoice_item',
  /**
   * AFTER invoice, not before it.
   *
   * `membership.invoice_id` references the bill that sold the plan, so listing
   * membership first meant a restore hit a foreign-key violation on the first
   * membership ever sold on a bill - which is the normal path. The file was
   * not restorable, and nothing said so until a rehearsal tried it.
   */
  'membership',
  /**
   * The redemption ledger. Omitted from this list entirely until the same
   * rehearsal, and its absence was the worse of the two faults: restoring
   * would have handed every member their spent benefits back, breaking both
   * "the same pick cannot be taken twice" and the reversal a void depends on.
   */
  'membership_redemption',
  'inventory_transaction',
  'staff_performance',
  /**
   * References franchise, branch, staff and app_user, so it sits after all
   * four. Losing it loses the record of who was on the premises and when,
   * which is the one thing an attendance sheet exists to answer and which
   * nothing else in the database can reconstruct.
   */
  'staff_attendance',
  'review',
  'whatsapp_campaign',
  'whatsapp_message',
  'notification',
  /** Last: it references franchise, branch and app_user and nothing else. */
  'audit_log',
  /**
   * References franchise and app_user, so it sits after both.
   *
   * THE ONE TABLE HERE THAT CANNOT BE RECONSTRUCTED. Every other table can be
   * rebuilt, at least in principle, from bills, exports or the salon's own
   * knowledge of its business. Nothing anywhere else records that a named
   * person accepted version 2.1 of the Terms at a particular moment - so if
   * this is lost, the answer to a dispute is lost with it, permanently.
   */
  'terms_acceptance',
] as const

export type BackupFile = {
  version: 1
  takenAt: string
  tables: Record<string, unknown[]>
  counts: Record<string, number>
}

export async function createBackup(): Promise<{ json: BackupFile; gzipped: Buffer }> {
  const tables: Record<string, unknown[]> = {}
  const counts: Record<string, number> = {}

  for (const table of TABLES_IN_FK_ORDER) {
    // Table names come from the frozen list above, never from user input.
    const rows = await db.execute(sql.raw(`select * from "${table}"`))
    const list = Array.isArray(rows) ? rows : []
    tables[table] = list
    counts[table] = list.length
  }

  const json: BackupFile = {
    version: 1,
    takenAt: new Date().toISOString(),
    tables,
    counts,
  }

  const gzipped = gzipSync(Buffer.from(JSON.stringify(json)), { level: 9 })
  return { json, gzipped }
}

/**
 * Uploads to a PRIVATE Supabase Storage bucket named `backups`.
 *
 * Storage is a separate service from Postgres, so a corrupted database or a
 * bad migration does not take the backups with it. It does not protect against
 * losing the whole Supabase project - for that, pull a copy off-site
 * periodically with `npm run db:backup -- --out ./backup.json.gz`.
 */
export async function uploadBackup(gzipped: Buffer, name: string): Promise<boolean> {
  if (!env.SUPABASE_SERVICE_ROLE_KEY) {
    logger.warn('no service role key; backup not uploaded')
    return false
  }

  const url = `${env.SUPABASE_URL}/storage/v1/object/backups/${name}`

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/gzip',
        'x-upsert': 'true',
      },
      body: new Uint8Array(gzipped),
      signal: AbortSignal.timeout(120_000),
    })

    if (!res.ok) {
      logger.error(
        { status: res.status, body: await res.text().catch(() => '') },
        'backup upload failed',
      )
      return false
    }
    return true
  } catch (err) {
    logger.error({ err }, 'backup upload failed')
    return false
  }
}

/** Nightly job entry point. */
export async function runNightlyBackup(now = new Date()) {
  const { json, gzipped } = await createBackup()
  const stamp = now.toISOString().slice(0, 10)
  const name = `salon-${stamp}.json.gz`

  const uploaded = await uploadBackup(gzipped, name)
  const totalRows = Object.values(json.counts).reduce((a, b) => a + b, 0)

  logger.info(
    { name, uploaded, totalRows, sizeKb: Math.round(gzipped.length / 1024) },
    uploaded ? 'nightly backup stored' : 'nightly backup created but NOT stored',
  )

  // Surfacing a failed upload as a job failure means it retries, and shows up
  // in the queue rather than only in a log line nobody reads.
  if (!uploaded) throw new Error('Backup was created but could not be uploaded')

  return { name, totalRows, bytes: gzipped.length }
}

export function parseBackup(gzipped: Buffer): BackupFile {
  return JSON.parse(gunzipSync(gzipped).toString()) as BackupFile
}
