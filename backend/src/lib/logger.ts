import { createRequire } from 'node:module'
import pino from 'pino'
import { env, isProd } from '../config/env.js'

/**
 * Pretty logs in development, plain JSON everywhere else.
 *
 * WHY THIS IS GUARDED RATHER THAN A TERNARY ON isProd: `pino-pretty` is a
 * devDependency, so it does not exist in a production image built with
 * `npm ci --omit=dev`. Naming it as a transport target when it is absent makes
 * pino throw at construction - and because this module is imported before
 * anything else, that killed the process on boot with a stack trace about
 * transport targets and no mention of the actual cause.
 *
 * That happened on the first Railway deploy. NODE_ENV had not reached the
 * container, so `isProd` was false, so the logger asked for a module that was
 * not installed. A missing environment variable should not be able to take the
 * API down before it can log why it is unhappy - the salon's till is on the
 * other end of this process.
 *
 * So: ask whether the module can actually be resolved, and fall back to JSON if
 * it cannot. Wrong-looking logs are always better than no service.
 */
function prettyTransport() {
  if (isProd) return undefined
  try {
    createRequire(import.meta.url).resolve('pino-pretty')
    return { target: 'pino-pretty', options: { colorize: true } } as const
  } catch {
    return undefined
  }
}

/**
 * What a request log line may say about the request. An ALLOW-list, not a
 * deny-list.
 *
 * The default serializer wrote the full URL and every header, and both carried
 * things a log must not hold:
 *   - the QUERY STRING. The billing screen looks a customer up with
 *     `GET /customers/lookup?phone=9876543210`, and every customer and invoice
 *     search puts a name or a number there. Meta's webhook handshake puts
 *     WHATSAPP_WEBHOOK_VERIFY_TOKEN there too.
 *   - every HEADER, including `x-hub-signature-256` on Meta's webhooks, and the
 *     forwarding chain.
 * A deny-list of known-bad headers would be wrong the day somebody adds a new
 * one, so this names the few fields worth keeping and drops everything else.
 *
 * Query parameter NAMES survive, without their values: "this was a lookup by
 * phone" is what a debugger needs, the number itself is not.
 *
 * The IP is Express's `req.ip`, which honours the one trusted proxy hop (see
 * app.ts). The socket address would only ever be Railway's proxy.
 *
 * Receives the RAW Express request: app.ts turns off pino-http's
 * `wrapSerializers`, because wrapping pre-serialises with the standard
 * serializers first - and for errors that means this file would only ever see
 * a plain object with the query values already copied into it.
 */
type RawRequest = {
  id?: unknown
  method?: string
  originalUrl?: string
  url?: string
  headers?: Record<string, unknown>
  ip?: string
}

export function requestSerializer(req: RawRequest) {
  const url = String(req.originalUrl ?? req.url ?? '')
  const q = url.indexOf('?')
  const queryKeys = q === -1
    ? []
    : [...new URLSearchParams(url.slice(q + 1)).keys()]
  return {
    id: req.id,
    method: req.method,
    path: q === -1 ? url : url.slice(0, q),
    ...(queryKeys.length > 0 ? { queryKeys: [...new Set(queryKeys)] } : {}),
    ip: req.ip,
    userAgent: req.headers?.['user-agent'],
  }
}

/** The response says how it ended, nothing more. Headers can name files. */
export function responseSerializer(res: { statusCode?: number }) {
  return { statusCode: res.statusCode }
}

/**
 * Errors, with the VALUES that were in flight taken out.
 *
 * Drizzle wraps every failed query as "Failed query: <sql>\nparams: <values>",
 * and the values are whatever was being written - a customer's name, a phone
 * number. Postgres adds a `detail` that repeats them for a constraint
 * violation: `Key (franchise_id, phone)=(…, 9876543210) already exists.` The
 * SQL text, the error code and the constraint name are what diagnose the
 * failure; the values only make the log a copy of the database.
 *
 * Applied recursively through `cause`, because the Postgres error sits inside
 * the Drizzle one.
 */
const UNSAFE_ERROR_FIELDS = new Set(['params', 'detail', 'where', 'internalQuery'])

export function errorSerializer(err: unknown, depth = 0): unknown {
  if (!(err instanceof Error) || depth > 5) return err

  const e = err as Error & { query?: unknown; params?: unknown; cause?: unknown }
  const isQueryError = typeof e.query === 'string' && 'params' in e
  const message = isQueryError ? `Failed query: ${String(e.query)}` : e.message

  const out: Record<string, unknown> = {
    type: e.constructor?.name ?? 'Error',
    message,
    stack: e.stack?.replace(e.message, message),
  }
  for (const key of Object.keys(e)) {
    if (key === 'cause' || UNSAFE_ERROR_FIELDS.has(key)) continue
    out[key] = (e as unknown as Record<string, unknown>)[key]
  }
  if (e.cause !== undefined) out.cause = errorSerializer(e.cause, depth + 1)
  return out
}

export const logger = pino({
  level: isProd ? 'info' : 'debug',
  transport: prettyTransport(),
  base: undefined,
  serializers: { err: (err: unknown) => errorSerializer(err) },
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', '*.password'],
    remove: true,
  },
})

export const logLevel = env.NODE_ENV
