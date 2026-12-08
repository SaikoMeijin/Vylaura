/**
 * Every failure the API can return. Mirrors the ErrorCode union in the
 * backend's lib/errors.ts - if that list changes, this one must too.
 *
 * NETWORK is ours, not the server's: it covers the API being unreachable,
 * which needs different copy from anything the server itself can say.
 */
export type ApiErrorCode =
  | "VALIDATION_FAILED"
  | "UNAUTHENTICATED"
  | "NOT_INVITED"
  | "PLATFORM_ONLY"
  | "FORBIDDEN"
  | "WRONG_BRANCH"
  | "NOT_FOUND"
  | "CONFLICT"
  | "INSUFFICIENT_STOCK"
  | "BUSINESS_RULE"
  | "RATE_LIMITED"
  | "INTERNAL"
  | "NETWORK";

export type FieldError = { field: string; message: string };

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details: unknown;

  /**
   * @param message Comes from the API and is written to be shown to a user
   *   as-is. Show it. Do not replace it with your own copy.
   */
  constructor(
    code: ApiErrorCode,
    message: string,
    status: number,
    details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function isApiError(err: unknown): err is ApiError {
  return err instanceof ApiError;
}

/**
 * True when a 404 is the expected answer rather than a failure - the billing
 * screen's phone lookup, where "no such customer" means "new walk-in" and
 * opens the quick-add form.
 */
export function isNotFound(err: unknown): boolean {
  return isApiError(err) && err.code === "NOT_FOUND";
}

/**
 * Turns a VALIDATION_FAILED payload into something react-hook-form's setError
 * can consume. The backend sends details as an array of { field, message }.
 */
export function fieldErrors(err: unknown): Record<string, string> {
  if (!isApiError(err) || err.code !== "VALIDATION_FAILED") return {};
  if (!Array.isArray(err.details)) return {};

  const out: Record<string, string> = {};
  for (const item of err.details as FieldError[]) {
    if (item && typeof item.field === "string") out[item.field] = item.message;
  }
  return out;
}
