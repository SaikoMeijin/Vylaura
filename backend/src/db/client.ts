import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema/index.js'

/**
 * Runtime connection: the TRANSACTION pooler (port 6543).
 *
 * prepare: false is required - the transaction pooler hands the connection
 * back after every statement, so prepared statements cannot survive between
 * them. Leaving this on produces intermittent "prepared statement does not
 * exist" errors that only appear under concurrency.
 *
 * Migrations use DIRECT_URL (session pooler, 5432) instead - see drizzle.config.ts.
 */
const client = postgres(process.env.DATABASE_URL!, {
  prepare: false,
  max: 10,
})

export const db = drizzle(client, { schema })

/**
 * Closes the pool. The server calls this on SIGTERM; tests call it in their
 * teardown - without it the open pool keeps the Node process alive and the
 * test runner hangs forever instead of exiting.
 */
export const closeDb = () => client.end()

export type Db = typeof db
