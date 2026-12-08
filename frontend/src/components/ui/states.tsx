"use client";

import { isApiError } from "@/lib/api/errors";
import { Button } from "./button";

/**
 * An empty screen always offers the next action. "No customers yet" on its own
 * tells someone they are stuck; a button tells them what to do about it.
 */
export function EmptyState({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <p className="text-[0.95rem] font-medium text-cream">{title}</p>
      {hint && <p className="max-w-sm text-sm text-dim">{hint}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/**
 * Shows the API's own message. The backend writes `message` to be read by a
 * person, so replacing it with generic copy throws away the only text that
 * actually explains what went wrong.
 */
export function ErrorState({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  const message = isApiError(error)
    ? error.message
    : "Something went wrong. Please try again.";

  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center"
    >
      <p className="max-w-md text-[0.95rem] text-cream">{message}</p>
      {onRetry && (
        <Button size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** Inline banner for a failure inside a form or panel. */
export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const message = isApiError(error)
    ? error.message
    : "Something went wrong. Please try again.";

  return (
    <p
      role="alert"
      className="rounded-lg border border-error/40 bg-error-wash px-3.5 py-2.5 text-sm text-cream"
    >
      {message}
    </p>
  );
}
