"use client";

import { Users } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Segmented } from "@/components/ui/field";
import { SkeletonRows } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { useFootfall } from "@/hooks/use-dashboard";
import type { Footfall } from "@/types/dashboard";

/**
 * How many people came in today, and the trend behind it.
 *
 * A VISIT IS A BILL, not a distinct person, and the card says so rather than
 * leaving an owner to assume otherwise: somebody who comes twice in a day is
 * two visits, and it is the only count that can include an anonymous walk-in
 * at all. Getting that wrong in either direction makes the number useless for
 * the thing it is actually for, which is comparing days.
 */
export function FootfallCard({
  period,
  onPeriodChange,
}: {
  period: "week" | "month";
  onPeriodChange: (period: "week" | "month") => void;
}) {
  const footfall = useFootfall(period);

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
        <div>
          <h2 className="flex items-center gap-2 text-[0.95rem] font-semibold text-cream">
            <Users className="h-4 w-4 text-gold" aria-hidden="true" />
            People today
          </h2>
          <p className="mt-0.5 text-xs text-dim">
            Counted as completed bills, walk-ins included
          </p>
        </div>

        <Segmented
          name="Footfall period"
          value={period}
          onChange={onPeriodChange}
          options={[
            { value: "week", label: "7 days" },
            { value: "month", label: "30 days" },
          ]}
        />
      </div>

      {footfall.isLoading ? (
        <SkeletonRows rows={4} />
      ) : footfall.error ? (
        <ErrorState error={footfall.error} onRetry={() => footfall.refetch()} />
      ) : footfall.data ? (
        <FootfallBody data={footfall.data} />
      ) : null}
    </Card>
  );
}

function FootfallBody({ data }: { data: Footfall }) {
  const { today, series, totals } = data;

  return (
    <div className="px-5 pt-4 pb-4">
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <span className="tabular text-4xl font-bold text-gold">{today}</span>
        <span className="text-sm text-dim">
          {today === 1 ? "person" : "people"} in today
        </span>
      </div>

      <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-xs text-dim">
        <span className="tabular">
          {totals.dailyAverage} a day on average
        </span>
        {/* Only worth saying when there is one. A "busiest day" on a week with
            no bills at all would be a made-up fact. */}
        {totals.busiestDate && (
          <span className="tabular">
            Busiest {shortDate(totals.busiestDate)} · {totals.busiestVisits}
          </span>
        )}
        {totals.walkIns > 0 && (
          <span
            className="tabular"
            title="Bills with no customer record. A high share means numbers are not being captured at the counter."
          >
            {totals.walkIns} walk-in{totals.walkIns === 1 ? "" : "s"}
          </span>
        )}
      </div>

      <Bars series={series} />
    </div>
  );
}

/**
 * A plain bar per day, drawn as inline SVG.
 *
 * Bars rather than a line, because this is a count of discrete days and a line
 * between them implies a continuum that does not exist. Hand-drawn for the
 * same reason as RevenueTrend: one series, no interaction, and a charting
 * library would cost more than the whole page.
 */
function Bars({ series }: { series: Footfall["series"] }) {
  const width = 640;
  const height = 140;
  const pad = { top: 10, right: 2, bottom: 20, left: 2 };

  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const max = Math.max(...series.map((d) => d.visits), 1);
  const slot = innerW / series.length;
  // A visible gap between bars, but never so wide that 30 days vanish.
  const barW = Math.max(slot - Math.min(6, slot * 0.3), 1.5);

  const last = series[series.length - 1];

  return (
    <>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-3 h-32 w-full"
        role="img"
        aria-label={`Visits per day over the last ${series.length} days, busiest ${max}`}
        preserveAspectRatio="none"
      >
        {/* Baseline and midline, so a short bar still has something to sit on. */}
        {[0.5, 1].map((f) => (
          <line
            key={f}
            x1={pad.left}
            x2={width - pad.right}
            y1={pad.top + innerH * f}
            y2={pad.top + innerH * f}
            stroke="#2b2b2b"
            strokeWidth="1"
          />
        ))}

        {series.map((day, i) => {
          const h = (day.visits / max) * innerH;
          const x = pad.left + i * slot + (slot - barW) / 2;
          const isToday = i === series.length - 1;
          return (
            <rect
              key={day.date}
              x={x}
              // A zero day still gets a 1px sliver, so a quiet day reads as
              // "nobody came" rather than as a gap in the data.
              y={pad.top + innerH - Math.max(h, 1)}
              width={barW}
              height={Math.max(h, 1)}
              rx="1"
              fill={isToday ? "#d4af37" : "#6b5a24"}
            >
              <title>
                {shortDate(day.date)}: {day.visits} visit
                {day.visits === 1 ? "" : "s"}
              </title>
            </rect>
          );
        })}
      </svg>

      <div className="flex justify-between text-[0.7rem] text-dim">
        <span>{shortDate(series[0]!.date)}</span>
        <span>{last ? `${shortDate(last.date)} (today)` : ""}</span>
      </div>
    </>
  );
}

/** The API sends "2026-09-10", already in salon-local terms. */
function shortDate(iso: string): string {
  const [, month, day] = iso.split("-");
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  return `${day} ${months[Number(month) - 1] ?? ""}`;
}
