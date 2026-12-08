"use client";

import { useId } from "react";
import { formatMoneyWhole } from "@/lib/format";
import type { TrendPoint } from "@/types/dashboard";

/**
 * Daily revenue as an area chart, drawn as inline SVG.
 *
 * Hand-drawn rather than pulled from a charting library: it is one series with
 * no interaction, and a library would cost more bundle than the whole page.
 * Money stays a string everywhere except the geometry here, where Number() is
 * only ever used to position a pixel.
 */
export function RevenueTrend({ points }: { points: TrendPoint[] }) {
  const gradientId = useId();

  if (points.length === 0) {
    return (
      <p className="px-5 py-12 text-center text-sm text-dim">
        No completed bills this month yet.
      </p>
    );
  }

  const width = 640;
  const height = 180;
  const pad = { top: 12, right: 4, bottom: 22, left: 4 };

  const values = points.map((p) => Number(p.amount));
  const max = Math.max(...values, 1);

  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const x = (i: number) =>
    points.length === 1
      ? pad.left + innerW / 2
      : pad.left + (i / (points.length - 1)) * innerW;
  const y = (v: number) => pad.top + innerH - (v / max) * innerH;

  const line = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${x(i).toFixed(1)} ${y(Number(p.amount)).toFixed(1)}`)
    .join(" ");

  const area = `${line} L ${x(points.length - 1).toFixed(1)} ${pad.top + innerH} L ${x(0).toFixed(1)} ${pad.top + innerH} Z`;

  const peakIndex = values.indexOf(Math.max(...values));
  const total = values.reduce((a, b) => a + b, 0);

  return (
    <div className="px-5 pt-2 pb-4">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <span className="tabular text-xs text-dim">
          Peak {formatMoneyWhole(String(max))} on{" "}
          {shortDate(points[peakIndex]!.date)}
        </span>
        <span className="tabular text-xs text-dim">
          {formatMoneyWhole(total.toFixed(2))} this month
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-44 w-full"
        role="img"
        aria-label={`Daily revenue, ${points.length} days, peak ${formatMoneyWhole(String(max))}`}
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#d4af37" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#d4af37" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Faint baseline and midline, so the shape has something to sit on. */}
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

        <path d={area} fill={`url(#${gradientId})`} />
        <path
          d={line}
          fill="none"
          stroke="#d4af37"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />

        {/* Emphasise the last day - that is the number an owner looks for. */}
        <circle
          cx={x(points.length - 1)}
          cy={y(values[values.length - 1]!)}
          r="3.5"
          fill="#d4af37"
        />
      </svg>

      <div className="flex justify-between text-[0.7rem] text-dim">
        <span>{shortDate(points[0]!.date)}</span>
        <span>{shortDate(points[points.length - 1]!.date)}</span>
      </div>
    </div>
  );
}

/** The API sends a plain "2026-08-29" date, already in salon-local terms. */
function shortDate(iso: string): string {
  const [, month, day] = iso.split("-");
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  return `${day} ${months[Number(month) - 1] ?? ""}`;
}
