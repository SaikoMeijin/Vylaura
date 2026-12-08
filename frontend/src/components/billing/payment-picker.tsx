"use client";

import { Split as SplitIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format";
import { Input } from "@/components/ui/field";
import type { PaymentMethod, PaymentSplit } from "@/types/billing";

/**
 * A split as the receptionist is entering it, which is not yet a PaymentSplit.
 *
 * Empty strings are allowed here and nowhere else: a field being typed into
 * passes through "" and "4", and forcing "0.00" into it the moment it is
 * cleared makes the field impossible to edit.
 */
export type SplitDraft = { cash: string; upi: string; card: string };

export const EMPTY_SPLIT: SplitDraft = { cash: "", upi: "", card: "" };

const METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "card", label: "Card" },
];

/** "" and "4.5" alike, in paise. Never used for a total that is charged. */
const paise = (value: string) =>
  value.trim() === "" ? 0 : Math.round(Number(value) * 100);

/** What is still unaccounted for, in paise. Negative means over-allocated. */
export function splitShortfall(draft: SplitDraft, total: string): number {
  return (
    paise(total) - (paise(draft.cash) + paise(draft.upi) + paise(draft.card))
  );
}

/**
 * The draft as the API wants it: either a real split, or the single method it
 * actually turned out to be.
 *
 * A "split" where one method carries the whole bill is not a split, and the
 * server collapses it back to a plain payment anyway - sending it as one would
 * badge an ordinary cash bill in the register as split. But it has to collapse
 * to the method the receptionist TYPED THE MONEY UNDER, not to whichever
 * button happened to be selected before they chose Split. Returning the split
 * alone and letting the caller fall back to that button is how a bill paid
 * entirely by UPI gets filed as cash.
 */
export function resolveTender(
  draft: SplitDraft,
  fallback: PaymentMethod,
): { paymentSplit: PaymentSplit } | { paymentMethod: PaymentMethod } {
  const parts: PaymentSplit = {
    cash: (paise(draft.cash) / 100).toFixed(2),
    upi: (paise(draft.upi) / 100).toFixed(2),
    card: (paise(draft.card) / 100).toFixed(2),
  };

  const used = METHODS.map((m) => m.value).filter(
    (method) => Number(parts[method]) > 0,
  );

  if (used.length > 1) return { paymentSplit: parts };
  return { paymentMethod: used[0] ?? fallback };
}

/**
 * How the bill was paid.
 *
 * Four options where there were three: the fourth is the customer who hands
 * over some notes and pays the rest by UPI, which the salon has been recording
 * as whichever method the receptionist guessed was closer. The amounts are
 * typed, not the percentages - notes are what is actually counted at the end
 * of the day.
 *
 * The panel refuses to let a split through unless it adds up. That is enforced
 * again on the server, because a till that does not reconcile can only be
 * fixed while the customer is still standing there.
 */
export function PaymentPicker({
  total,
  method,
  onMethodChange,
  split,
  onSplitChange,
}: {
  /** The quote total. "" while there is no quote yet. */
  total: string;
  method: PaymentMethod;
  onMethodChange: (method: PaymentMethod) => void;
  /** Non-null means the receptionist is splitting this bill. */
  split: SplitDraft | null;
  onSplitChange: (split: SplitDraft | null) => void;
}) {
  const shortfall = split ? splitShortfall(split, total || "0.00") : 0;

  function setPart(part: keyof SplitDraft, value: string) {
    // Digits and at most one decimal point. Anything else is a typo the server
    // would reject after the receptionist had moved on.
    if (!/^\d*\.?\d{0,2}$/.test(value)) return;
    onSplitChange({ ...(split ?? EMPTY_SPLIT), [part]: value });
  }

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-dim">Payment</p>

      <div
        role="radiogroup"
        aria-label="Payment method"
        className="inline-flex flex-wrap rounded-lg border border-line p-1"
      >
        {METHODS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={!split && method === opt.value}
            onClick={() => {
              onSplitChange(null);
              onMethodChange(opt.value);
            }}
            className={cn(
              "rounded-md px-4 py-2 text-sm font-medium transition-colors",
              !split && method === opt.value
                ? "bg-gold text-[#1a1a1a]"
                : "text-dim hover:text-cream",
            )}
          >
            {opt.label}
          </button>
        ))}
        <button
          type="button"
          role="radio"
          aria-checked={Boolean(split)}
          onClick={() => onSplitChange(split ?? EMPTY_SPLIT)}
          className={cn(
            "flex items-center gap-1.5 rounded-md px-4 py-2 text-sm font-medium transition-colors",
            split ? "bg-gold text-[#1a1a1a]" : "text-dim hover:text-cream",
          )}
        >
          <SplitIcon className="h-3.5 w-3.5" aria-hidden="true" />
          Split
        </button>
      </div>

      {split && (
        <div className="space-y-2.5 rounded-lg border border-line bg-bg/40 p-3.5">
          <p className="text-xs text-dim">
            Enter what the customer paid each way. They have to add up to{" "}
            <span className="tabular text-cream">
              {formatMoney(total || "0.00")}
            </span>
            .
          </p>

          {METHODS.map((opt) => (
            <div key={opt.value} className="flex items-center gap-3">
              <label
                htmlFor={`split-${opt.value}`}
                className="w-12 shrink-0 text-sm text-dim"
              >
                {opt.label}
              </label>
              <div className="relative flex-1">
                <span className="absolute top-1/2 left-3 -translate-y-1/2 text-sm text-dim">
                  ₹
                </span>
                <Input
                  id={`split-${opt.value}`}
                  inputMode="decimal"
                  placeholder="0.00"
                  value={split[opt.value]}
                  onChange={(e) => setPart(opt.value, e.target.value)}
                  className="tabular py-2 pl-7 text-right"
                />
              </div>
              {/*
                * Fills this method with whatever is left.
                *
                * The second amount in a split is always "the rest", and making
                * the receptionist subtract it in their head at the counter is
                * how a bill ends up ten rupees out.
                */}
              {shortfall > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setPart(
                      opt.value,
                      ((paise(split[opt.value]) + shortfall) / 100).toFixed(2),
                    )
                  }
                  className="shrink-0 text-xs text-gold underline-offset-4 hover:underline"
                >
                  Rest
                </button>
              )}
            </div>
          ))}

          {shortfall !== 0 && (
            <p className="text-xs text-warning">
              {shortfall > 0
                ? `${formatMoney((shortfall / 100).toFixed(2))} still to account for.`
                : `${formatMoney((-shortfall / 100).toFixed(2))} more than the bill.`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
