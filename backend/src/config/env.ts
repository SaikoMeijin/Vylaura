import 'dotenv/config'
import { z } from 'zod'

/**
 * Validated once, at boot. A missing or malformed variable crashes the process
 * immediately with a readable message - far better than a null slipping into a
 * connection string and surfacing as a confusing runtime error an hour later.
 */
const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(4000),
  /**
   * Allowed browser origins, comma-separated.
   *
   * A LIST rather than one value, because a single origin cannot cover the
   * case that matters in development: testing on a real phone. The phone loads
   * the app over the machine's LAN address, so the API has to accept that
   * origin - but setting it alone locks the developer's own localhost tab out
   * of the same API, and swapping the value back and forth is how an afternoon
   * disappears.
   *
   * Production is unaffected: one value parses to a list of one.
   */
  CORS_ORIGIN: z.string().default('http://localhost:3000'),

  /** Transaction pooler (6543) - the API at runtime. */
  DATABASE_URL: z.string().url(),
  /**
   * Session pooler (5432) - drizzle-kit migrations AND pg-boss, which holds
   * long-lived connections and takes advisory locks. Neither survives a
   * connection being handed back after every statement.
   */
  DIRECT_URL: z.string().url(),

  SUPABASE_URL: z.string().url(),
  SUPABASE_JWKS_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),

  /**
   * WhatsApp - optional until Meta business verification completes. The client
   * reports isConfigured() false and sends become logged no-ops, so the rest
   * of the product runs normally in the meantime.
   */
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: z.string().optional(),
  /**
   * Meta App Secret, used to verify the HMAC on every delivery webhook.
   *
   * Without it the webhook endpoint is an unauthenticated write: anybody who
   * finds the URL can post fake delivery statuses. The handler FAILS CLOSED
   * when this is unset, which is correct while WhatsApp is still inert.
   */
  WHATSAPP_APP_SECRET: z.string().optional(),

  REDIS_URL: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),

  /**
   * RETENTION. Deliberately has NO DEFAULT.
   *
   * How many months a customer may go without a visit before their identity is
   * erased. Leaving it unset means the retention job does nothing at all, which
   * is the correct behaviour until somebody has decided what the period should
   * be.
   *
   * There is no defensible default to ship here. The right number depends on
   * how long the business must keep books of account, what it told customers
   * when it collected their details, and advice this codebase is not qualified
   * to give. A guess baked into a default would erase real customer records on
   * a schedule nobody chose. See docs/runbooks.md, Runbook 2.
   */
  RETENTION_CUSTOMER_INACTIVE_MONTHS: z.coerce.number().int().min(1).optional(),

  /**
   * The job reports and changes nothing until this is explicitly `true`.
   *
   * Two separate switches, because the first run after choosing a period should
   * tell you how many customers it is about to erase, not erase them. Erasure
   * is irreversible.
   */
  RETENTION_ENFORCE: z.enum(['true', 'false']).default('false')
    .transform((v) => v === 'true'),

  /**
   * A safety valve, not a legal period: the most identities one run may erase.
   *
   * A wrong month value cannot then take out the whole customer base overnight;
   * it takes out this many, which is small enough to notice in the audit log
   * and stop. Raise it deliberately once the period is known to be right.
   */
  RETENTION_MAX_PER_RUN: z.coerce.number().int().min(1).max(10_000).default(200),

  /**
   * Google Business Profile - optional until the restricted `business.manage`
   * scope is granted. The client reports isConfigured() false meanwhile.
   */
  GOOGLE_BUSINESS_CLIENT_ID: z.string().optional(),
  GOOGLE_BUSINESS_CLIENT_SECRET: z.string().optional(),
  /**
   * LEGACY, and on its way out. A single platform-wide token meant Vylaura's
   * own Google account had to be a manager of every salon's profile. Each
   * branch now connects its own account and stores its own encrypted token; this
   * remains only so an existing single-tenant setup keeps working until it is
   * migrated. Per-branch tokens always take precedence.
   */
  GOOGLE_BUSINESS_REFRESH_TOKEN: z.string().optional(),
  /**
   * Where Google sends the salon's browser after they approve access. Must
   * match a redirect URI registered on the OAuth client, exactly.
   *
   * Points at the FRONTEND, not this API: the callback arrives as a browser
   * navigation carrying no Authorization header, so the page receives the code
   * and hands it to the backend on an authenticated request. That keeps the
   * whole flow inside the existing Supabase session model.
   */
  GOOGLE_BUSINESS_REDIRECT_URI: z.string().url().optional(),
  /**
   * 32 bytes as 64 hex characters, encrypting each salon's Google refresh
   * token at rest. Required before any salon can connect.
   *   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   */
  TOKEN_ENCRYPTION_KEY: z.string().optional(),
  LLM_MODEL: z.string().default('claude-haiku-4-5'),
  SENTRY_DSN: z.string().optional(),
})

const parsed = schema.safeParse(process.env)

if (!parsed.success) {
  console.error('Invalid environment configuration:')
  for (const issue of parsed.error.issues) {
    console.error(`  ${issue.path.join('.')}: ${issue.message}`)
  }
  process.exit(1)
}

export const env = parsed.data
export const isProd = env.NODE_ENV === 'production'
