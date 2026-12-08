/**
 * Every error the API returns goes through AppError. See the table in
 * docs/api-contracts.md - this enum and that table must stay in sync.
 */
export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHENTICATED'
  | 'NOT_INVITED'
  | 'PLATFORM_ONLY'
  | 'FORBIDDEN'
  | 'WRONG_BRANCH'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INSUFFICIENT_STOCK'
  | 'BUSINESS_RULE'
  | 'RATE_LIMITED'
  | 'INTERNAL'

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  NOT_INVITED: 403,
  PLATFORM_ONLY: 403,
  FORBIDDEN: 403,
  WRONG_BRANCH: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INSUFFICIENT_STOCK: 409,
  BUSINESS_RULE: 422,
  RATE_LIMITED: 429,
  INTERNAL: 500,
}

export class AppError extends Error {
  readonly code: ErrorCode
  readonly status: number
  readonly details?: unknown

  /** @param message Shown to the user as-is. Keep it human and actionable. */
  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.status = STATUS[code]
    this.details = details
  }
}

export const notFound = (what: string) =>
  new AppError('NOT_FOUND', `${what} not found.`)

export const forbidden = (message = 'You do not have permission to do that.') =>
  new AppError('FORBIDDEN', message)

export const businessRule = (message: string, details?: unknown) =>
  new AppError('BUSINESS_RULE', message, details)

/**
 * Whether a thrown error is a Postgres unique-violation, optionally on one
 * named constraint.
 *
 * THE PG ERROR IS NESTED, which is the whole reason this exists. Drizzle wraps
 * a failed statement in its own Error and hangs the driver's error off
 * `cause`, so the obvious `err.code === '23505'` is ALWAYS false - `code` on
 * the wrapper is undefined. Four call sites had that check and every one of
 * them fell through to a raw 500: a duplicate category name, a duplicate
 * branch code, and the billing idempotency race all surfaced to the user as
 * "Failed query: insert into ..." instead of the clean 409 each had written a
 * message for.
 *
 * The chain is walked rather than reading `err.cause` once, because nothing
 * guarantees the depth stays at one - a transaction adds a layer.
 */
export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  type PgLike = {
    code?: string
    constraint_name?: string
    constraint?: string
    message?: string
    cause?: unknown
  }

  // Bounded, so a self-referencing cause cannot spin forever.
  for (let node = err as PgLike | undefined, depth = 0; node && depth < 8; depth++) {
    if (node.code === '23505') {
      if (!constraint) return true
      return (
        node.constraint_name === constraint ||
        node.constraint === constraint ||
        Boolean(node.message?.includes(constraint))
      )
    }
    node = node.cause as PgLike | undefined
  }
  return false
}
