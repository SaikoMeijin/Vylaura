"use client";

import { CalendarClock } from "lucide-react";
import { formatDate } from "@/lib/format";
import { Input, Label } from "@/components/ui/field";
import type { Backdate } from "@/types/billing";

/**
 * Today and now, as the SALON's clock reads them.
 *
 * en-CA renders "2026-09-07", which is the format the inputs and the API both
 * want. Building it from the browser's own date would be one timezone away
 * from the salon's for anyone travelling, and would cap the date picker on the
 * wrong day.
 */
export function salonToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function salonNowTime(): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
}

/**
 * Entering a bill the salon missed.
 *
 * Deliberately behind a tick rather than always on screen. Almost every bill
 * is rung up as it happens, and a date field sitting open on the billing panel
 * is a field somebody will eventually change by accident - which silently
 * moves a sale into another day's takings.
 *
 * The date and time are read as the salon's wall clock, never the browser's.
 * What is entered here becomes the bill's date everywhere: the register, the
 * day's revenue, the month's commission, and which discount rules it is priced
 * against.
 */
export function BackdateField({
  value,
  onChange,
  disabledReason,
}: {
  /** Null when this is an ordinary bill happening now. */
  value: Backdate | null;
  onChange: (value: Backdate | null) => void;
  /** Set when the signed-in user may not backdate. Staff cannot. */
  disabledReason?: string;
}) {
  const today = salonToday();

  if (disabledReason) return null;

  return (
    <div className="space-y-2">
      <label className="flex items-start gap-2 text-sm text-dim">
        <input
          type="checkbox"
          checked={value !== null}
          onChange={(e) =>
            onChange(
              e.target.checked
                ? { date: today, time: salonNowTime() }
                : null,
            )
          }
          className="mt-0.5 h-4 w-4 accent-[#d4af37]"
        />
        <span>
          <span className="flex items-center gap-1.5 text-cream">
            <CalendarClock className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
            This bill is from an earlier date
          </span>
          <span className="block text-xs text-dim">
            For a bill that was missed at the time.
          </span>
        </span>
      </label>

      {value && (
        <div className="space-y-2.5 rounded-lg border border-gold/30 bg-gold-wash p-3.5">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <Label htmlFor="backdate-date">Date</Label>
              <Input
                id="backdate-date"
                type="date"
                // No future bills, and the server refuses one anyway - this is
                // so the picker cannot offer what would be rejected.
                max={today}
                value={value.date}
                onChange={(e) =>
                  e.target.value && onChange({ ...value, date: e.target.value })
                }
                className="tabular py-2"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="backdate-time">Time</Label>
              <Input
                id="backdate-time"
                type="time"
                value={value.time}
                onChange={(e) =>
                  e.target.value && onChange({ ...value, time: e.target.value })
                }
                className="tabular py-2"
              />
            </div>
          </div>

          <p className="text-xs leading-relaxed text-dim">
            This bill will be recorded on{" "}
            {/* Noon UTC is the same calendar day in IST whatever the
                browser's own timezone is. "T00:00" would be read as local
                midnight and could render the day before. */}
            <span className="text-cream">
              {formatDate(`${value.date}T12:00:00Z`)}
            </span>{" "}
            at <span className="tabular text-cream">{value.time}</span>, and
            counts towards that day and month. Discounts are applied as they
            stood then.{" "}
            <span className="text-warning">No WhatsApp bill is sent.</span>
          </p>
        </div>
      )}
    </div>
  );
}
