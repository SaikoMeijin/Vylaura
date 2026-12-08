"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  MONTHS,
  clampToPast,
  isSameMonth,
  istNow,
  stepMonth,
  type Period,
} from "@/lib/month";
import { Button } from "./button";
import { Select } from "./field";

/**
 * Month navigation for the screens that report by month.
 *
 * The arrows are the point. An owner reading a payout sheet moves one month at
 * a time - "what did I pay last month, and the month before that" - and doing
 * that through two dropdowns is four interactions per step. The selects stay
 * for jumping straight to a distant month rather than clicking back eleven
 * times.
 *
 * Forward stops at the current salon month, and the month list narrows in the
 * current year for the same reason: there is no data past today, and a payout
 * screen offering next month invites someone to act on a page of zeros that
 * means "not yet" rather than "nothing earned".
 */
export function MonthPicker({
  period,
  onChange,
  /** How far back the year dropdown reaches. Also where the ◀ arrow stops. */
  yearsBack = 3,
}: {
  period: Period;
  onChange: (period: Period) => void;
  yearsBack?: number;
}) {
  const now = istNow();
  const years = Array.from({ length: yearsBack + 1 }, (_, i) => now.year - i);
  const earliestYear = now.year - yearsBack;

  const atEarliest = period.year <= earliestYear && period.month === 1;
  const atCurrent = isSameMonth(period, now);

  /* In the current year there is no December to pick yet. Offering it and then
     silently correcting the choice is worse than not offering it. */
  const selectableMonths =
    period.year === now.year ? MONTHS.slice(0, now.month) : MONTHS;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        aria-label="Previous month"
        title="Previous month"
        disabled={atEarliest}
        onClick={() => onChange(stepMonth(period, -1))}
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>

      <Select
        aria-label="Month"
        value={period.month}
        onChange={(e) =>
          onChange(clampToPast({ ...period, month: Number(e.target.value) }, now))
        }
        className="w-36"
      >
        {selectableMonths.map((m, i) => (
          <option key={m} value={i + 1}>
            {m}
          </option>
        ))}
      </Select>

      <Select
        aria-label="Year"
        value={period.year}
        /* Switching to the current year from a December can land past today,
           so the clamp pulls it back to the latest real month. */
        onChange={(e) =>
          onChange(clampToPast({ ...period, year: Number(e.target.value) }, now))
        }
        className="w-28"
      >
        {years.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </Select>

      <Button
        size="sm"
        aria-label="Next month"
        title="Next month"
        disabled={atCurrent}
        onClick={() => onChange(stepMonth(period, 1))}
      >
        <ChevronRight className="h-4 w-4" />
      </Button>

      {/* Only worth screen space once they have wandered off it. */}
      {!atCurrent && (
        <Button size="sm" onClick={() => onChange(now)}>
          This month
        </Button>
      )}
    </div>
  );
}
