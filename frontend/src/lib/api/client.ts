import { env } from "@/lib/env";
import { supabase } from "@/lib/supabase/client";
import { ApiError, type ApiErrorCode } from "./errors";

/**
 * The one place an HTTP request to the API is made.
 *
 * Nothing else in this app may call fetch against the API directly. Every
 * request needs the Supabase JWT attached, and every response comes wrapped in
 * the { data } / { error } envelope - doing that in one place is what keeps a
 * component from quietly forgetting the token or swallowing an error message.
 */

export type Meta = { page: number; pageSize: number; total: number };
export type Paginated<T> = { data: T[]; meta: Meta };

export type Query = Record<
  string,
  string | number | boolean | undefined | null
>;

type Options = {
  query?: Query;
  body?: unknown;
  /**
   * Required by POST /billing/invoices. Generate ONE uuid when the receptionist
   * starts a bill and reuse the same value on every retry - a fresh key per
   * click bills the customer twice.
   */
  idempotencyKey?: string;
  signal?: AbortSignal;
};

function buildUrl(path: string, query?: Query): string {
  const url = new URL(
    `${env.API_BASE_URL.replace(/\/$/, "")}/${path.replace(/^\//, "")}`,
  );
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === "") continue;
    url.searchParams.set(key, String(value));
  }
  return url.toString();
}

/**
 * Throws rather than returning null when there is no session: every caller
 * would have to handle the null anyway, and an UNAUTHENTICATED error is
 * exactly what the app already knows how to react to.
 */
async function authHeaders(): Promise<Record<string, string>> {
  const {
    data: { session },
  } = await supabase().auth.getSession();

  if (!session) {
    throw new ApiError(
      "UNAUTHENTICATED",
      "Your session has expired. Please sign in again.",
      401,
    );
  }
  // Never log, display, or persist this value anywhere.
  return { Authorization: `Bearer ${session.access_token}` };
}

/** Reads the error envelope. Falls back to something honest if it is missing. */
async function toApiError(res: Response): Promise<ApiError> {
  let code: ApiErrorCode = "INTERNAL";
  let message = "Something went wrong. Please try again.";
  let details: unknown;

  try {
    const body = await res.json();
    if (body?.error) {
      code = (body.error.code as ApiErrorCode) ?? code;
      // The API writes `message` to be shown to a user as-is.
      message = body.error.message ?? message;
      details = body.error.details;
    }
  } catch {
    // Non-JSON response - a proxy error page, or the server died mid-request.
  }

  return new ApiError(code, message, res.status, details);
}

async function send(
  method: string,
  path: string,
  opts: Options = {},
): Promise<Response> {
  const headers: Record<string, string> = { ...(await authHeaders()) };

  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;

  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: opts.signal,
    });
  } catch (err) {
    // An aborted request is a normal part of debounced quoting, not a failure.
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError(
      "NETWORK",
      "Cannot reach the server. Check your connection and try again.",
      0,
    );
  }

  if (!res.ok) throw await toApiError(res);
  return res;
}

async function unwrap<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const body = await res.json();
  return body.data as T;
}

export const api = {
  get: async <T>(path: string, query?: Query, signal?: AbortSignal) =>
    unwrap<T>(await send("GET", path, { query, signal })),

  /** For endpoints that return { data, meta } rather than a bare { data }. */
  getList: async <T>(
    path: string,
    query?: Query,
    signal?: AbortSignal,
  ): Promise<Paginated<T>> => {
    const res = await send("GET", path, { query, signal });
    const body = await res.json();
    return {
      data: body.data as T[],
      meta: body.meta ?? {
        page: 1,
        pageSize: (body.data as T[]).length,
        total: (body.data as T[]).length,
      },
    };
  },

  post: async <T>(path: string, body?: unknown, opts?: Omit<Options, "body">) =>
    unwrap<T>(await send("POST", path, { ...opts, body })),

  patch: async <T>(path: string, body?: unknown) =>
    unwrap<T>(await send("PATCH", path, { body })),

  del: async <T>(path: string) => unwrap<T>(await send("DELETE", path)),
};

/**
 * Saves a streamed file (invoice PDF, report xlsx) to the user's machine.
 *
 * These endpoints stream bytes and require the Authorization header, so a plain
 * <a href> or window.open cannot fetch them - the browser would send no token
 * and get a 401. The response has to come back as a blob instead.
 *
 * The real filename lives in Content-Disposition, which the server now exposes
 * via CORS, so exports save under their proper name. `fallbackName` only
 * applies if that header is ever missing.
 */
export async function downloadFile(
  path: string,
  fallbackName: string,
  query?: Query,
): Promise<void> {
  const res = await send("GET", path, { query });
  const blob = await res.blob();

  const disposition = res.headers.get("Content-Disposition");
  const matched = disposition?.match(/filename="?([^"]+)"?/);
  const filename = matched?.[1] ?? fallbackName;

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
