"use client";

import { cn } from "@/lib/cn";
import { formatMoneyWhole } from "@/lib/format";
import { EmptyState } from "@/components/ui/states";
import type { WeekdayRow } from "@/types/reports";

/**
 * Takings by day of the week.
 *
 * Averaged per occurrence, so a month holding five Saturdays does not make
 * Saturday look better than it is. This is the chart that pays for itself: the
 * shortest bar is where an off-peak discount rule belongs.
 */
export function WeekdayPattern({
  rows,
  quietestDay,
}: {
  rows: WeekdayRow[];
  quietestDay: WeekdayRow | null;
}) {
  if (rows.length === 0) {
    return <EmptyState title="No completed bills this month yet" />;
  }

  const max = Math.max(...rows.map((r) => Number(r.avgPerDay)), 1);

  return (
    <ul className="space-y-2.5 p-5">
      {rows.map((row) => {
        const quiet = quietestDay?.day === row.day && rows.length > 1;
        const width = (Number(row.avgPerDay) / max) * 100;

        return (
          <li key={row.day} className="space-y-1">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate text-cream">
                {row.dayName}
                {quiet && (
                  <span className="ml-2 text-[0.65rem] tracking-wider text-warning uppercase">
                    Quietest
                  </span>
                )}
              </span>
              <span className="tabular shrink-0 text-muted">
                {formatMoneyWhole(row.avgPerDay)}
                <span className="ml-1 text-xs text-dim">a day</span>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line-soft">
                <div
                  className={cn(
                    "h-full rounded-full",
                    quiet ? "bg-warning/80" : "bg-gold/70",
                  )}
                  style={{ width: `${width}%` }}
                />
              </div>
              <span className="tabular w-16 shrink-0 text-right text-xs text-dim">
                {row.bills} bill{row.bills === 1 ? "" : "s"}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
