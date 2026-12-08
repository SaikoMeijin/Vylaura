/**
 * The two pieces of the restore rehearsal that must be right before anything
 * is written to a database.
 *
 * They live here rather than in `scripts/verify-restore.ts` because `scripts/`
 * is outside the test glob and outside `tsc`, and these are precisely the parts
 * where a bug is either dangerous (a rehearsal that wipes production) or silent
 * (a restore that writes the wrong value and still succeeds). The script is a
 * thin wrapper around them.
 *
 * Neither function touches a database, a clock, or the network.
 */

/** Names that say "this database is disposable". One must appear. */
const DISPOSABLE = /(scratch|restore|test|tmp|temp|verify|staging)/i

export type GuardResult =
  | { ok: true; host: string; database: string }
  | { ok: false; reason: string }

/**
 * Decides whether a connection string is safe to restore INTO.
 *
 * The restore truncates every table before importing, so a wrong answer here
 * destroys the live business. It is written to refuse on every doubt: an
 * unparseable production URL, a shared host and database name, or a scratch
 * database whose name does not announce that it is throwaway. There is no flag
 * to override it, because the situation where someone reaches for such a flag
 * is exactly the situation where they should stop.
 *
 * A different PORT on the same host and database name is NOT a different
 * database - that is the pooler versus the direct connection, which is how
 * Supabase exposes one database twice.
 */
export function checkRestoreTarget(
  target: string | undefined,
  live: readonly (string | undefined)[],
): GuardResult {
  if (!target) return { ok: false, reason: 'RESTORE_DATABASE_URL is not set.' }

  const production = live.filter((u): u is string => Boolean(u))

  for (const url of production) {
    if (target === url) {
      return { ok: false, reason: 'RESTORE_DATABASE_URL is the production database.' }
    }
  }

  let parsed: URL
  try {
    parsed = new URL(target)
  } catch {
    return { ok: false, reason: 'RESTORE_DATABASE_URL is not a valid connection string.' }
  }

  for (const url of production) {
    let p: URL
    try {
      p = new URL(url)
    } catch {
      // An unreadable production URL cannot be compared against, so it cannot
      // be ruled out. Refuse rather than assume.
      return {
        ok: false,
        reason: 'DATABASE_URL or DIRECT_URL could not be parsed, so this cannot be proven safe.',
      }
    }
    if (p.hostname === parsed.hostname && p.pathname === parsed.pathname) {
      return {
        ok: false,
        reason:
          'RESTORE_DATABASE_URL points at the same host and database as production '
          + `(${parsed.hostname}${parsed.pathname}).`,
      }
    }
  }

  const database = parsed.pathname.replace(/^\//, '')
  if (!database) {
    return { ok: false, reason: 'RESTORE_DATABASE_URL names no database.' }
  }

  /*
   * A positive signal, not merely the absence of a negative one. Requiring the
   * name to say "disposable" means a connection string copied from somewhere
   * else cannot pass by simply not matching production.
   */
  if (!DISPOSABLE.test(database)) {
    return {
      ok: false,
      reason:
        `Refusing to restore into a database called "${database}". Name the scratch `
        + 'database something that says it is disposable, for example "vylaura_restore_test".',
    }
  }

  return { ok: true, host: parsed.hostname, database }
}

/**
 * Turns a value that has been through JSON back into something Postgres can
 * read, to be sent as text with an explicit cast to the column's own type.
 *
 * JSON has no notion of `timestamptz`, `numeric`, an enum, or `int[]`. A round
 * trip flattens all of them into strings, numbers, objects and arrays, and
 * letting the driver infer the type from the JavaScript value is how a restore
 * quietly writes the wrong thing - a numeric read back as a float, an enum read
 * back as text, an int array read back as JSON. Casting to the type the column
 * actually has removes the inference entirely.
 *
 * `udt` is `udt_name` from `information_schema.columns`. Postgres names array
 * types with a leading underscore, so `int4[]` arrives as `_int4`, and that
 * underscore is the only signal separating a real array column from a `jsonb`
 * column that happens to hold a JSON array.
 */
export function toParam(value: unknown, udt: string): string | null {
  if (value === null || value === undefined) return null

  if (Array.isArray(value)) {
    if (udt.startsWith('_')) {
      // A Postgres array literal, not JSON: {1,2,3}.
      return `{${value.map((v) => (v === null ? 'NULL' : String(v))).join(',')}}`
    }
    return JSON.stringify(value)
  }

  // Dates only appear if a caller passes a live row rather than a parsed file.
  if (value instanceof Date) return value.toISOString()

  if (typeof value === 'object') return JSON.stringify(value)

  return String(value)
}
