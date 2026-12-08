import 'dotenv/config'
import { writeFileSync } from 'node:fs'
import { createBackup } from '../src/jobs/backup.js'
import { closeDb } from '../src/db/client.js'

/**
 * Pulls an off-site copy by hand.
 *
 *   npm run db:backup -- --out ./backup.json.gz
 *
 * The nightly job writes to a private Supabase Storage bucket, which survives
 * a bad migration but not the loss of the Supabase project itself. This is the
 * copy that lives somewhere else entirely, and it is also how you get a file to
 * feed `npm run db:verify-restore`.
 *
 * READ ONLY. It issues nothing but SELECTs, so it is safe against production -
 * which is the point, since production is the copy worth having.
 *
 * The file contains every customer name, phone number and bill in the system.
 * Treat it as the most sensitive artefact the project produces: encrypted disk,
 * never a shared drive, never email, never a git repository.
 */

const args = process.argv.slice(2)
const outArg = args.indexOf('--out')
const out = outArg >= 0 ? args[outArg + 1] : undefined

if (!out) {
  console.error('\n  Usage: npm run db:backup -- --out ./backup.json.gz\n')
  process.exit(1)
}

const { json, gzipped } = await createBackup()
writeFileSync(out, gzipped)

const totalRows = Object.values(json.counts).reduce((a, b) => a + b, 0)
const tables = Object.keys(json.counts).length

console.log(`\n  wrote  : ${out}`)
console.log(`  taken  : ${json.takenAt}`)
console.log(`  tables : ${tables}`)
console.log(`  rows   : ${totalRows}`)
console.log(`  size   : ${Math.round(gzipped.length / 1024)} KB`)
console.log('\n  This file contains personal data. Store it encrypted.\n')

await closeDb()
