import 'dotenv/config'
import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  schema: './src/db/schema/index.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    /**
     * DIRECT_URL = the SESSION pooler (port 5432), not the transaction pooler.
     * Migrations run DDL across multiple statements and need one connection
     * held for the whole session; transaction mode hands it back after each
     * statement and the migration fails halfway.
     *
     * Not the "direct connection" host either - that one is IPv6-only.
     */
    url: process.env.DIRECT_URL!,
  },
  verbose: true,
  strict: true,
})
