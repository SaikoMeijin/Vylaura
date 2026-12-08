"use client";

import { formatMoneyWhole } from "@/lib/format";
import type { Goal, GoalStatus } from "@/types/dashboard";

/**
 * The band comes from the SERVER as goal.status. Never recompute the 30/70/100
 * thresholds here - the owner dashboard and the franchise overview have to
 * agree about which branch is in trouble, and two implementations would
 * eventually disagree.
 */
const BAR: Record<GoalStatus, string> = {
  red: "bg-goal-red",
  amber: "bg-goal-amber",
  green: "bg-goal-green",
  gold: "bg-goal-gold",
};

const TEXT: Record<GoalStatus, string> = {
  red: "text-goal-red",
  amber: "text-goal-amber",
  green: "text-goal-green",
  gold: "text-goal-gold",
};

/** Days left in the current month, in salon-local time. */
function daysLeftInMonth(): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const year = get("year");
  const month = get("month");
  const day = get("day");
  const inMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Math.max(0, inMonth - day);
}

export function GoalBar({
  goal,
  label,
  compact,
}: {
  goal: Goal;
  label?: string;
  compact?: boolean;
}) {
  const remaining = (Number(goal.target) - Number(goal.current)).toFixed(2);
  const behind = Number(remaining) > 0;
  const days = daysLeftInMonth();

  return (
    <div className="space-y-2">
      {label && (
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-sm font-medium text-cream">{label}</span>
          <span className="tabular text-xs text-dim">
            {formatMoneyWhole(goal.current)} / {formatMoneyWhole(goal.target)}
          </span>
        </div>
      )}

      <div
        className="relative h-3 w-full overflow-hidden rounded-full bg-line-soft"
        role="progressbar"
        aria-valuenow={Math.min(goal.percent, 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label ? `${label} revenue goal` : "Revenue goal"}
      >
        <div
          className={`h-full rounded-full transition-[width] duration-500 ${BAR[goal.status]}`}
          style={{ width: `${Math.min(goal.percent, 100)}%` }}
        />
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className={`tabular text-sm font-semibold ${TEXT[goal.status]}`}>
          {goal.percent}%
        </span>
        {!compact && (
          <span className="tabular text-xs text-dim">
            {behind
              ? `${formatMoneyWhole(remaining)} to go`
              : `${formatMoneyWhole(Math.abs(Number(remaining)).toFixed(2))} past target`}
            {" · "}
            {days} day{days === 1 ? "" : "s"} left
          </span>
        )}
      </div>
    </div>
  );
}
