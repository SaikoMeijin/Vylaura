"use client";

import { AlertTriangle, Loader2, Sparkles } from "lucide-react";
import { formatMoney } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorNote } from "@/components/ui/states";
import { BackdateField } from "@/components/billing/backdate-field";
import {
  PaymentPicker,
  type SplitDraft,
} from "@/components/billing/payment-picker";
import type {
  AppliedDiscount,
  Backdate,
  PaymentMethod,
  Quote,
} from "@/types/billing";

/**
 * A discount's label, with the percentage only when there IS one.
 *
 * Some discounts are a flat rupee amount (the Royal member benefit) and a
 * service offer spanning two different rates has no single percentage. Both
 * carry "0.00", and printing it produced "Advance Hairset offer (0.00%)"
 * beside a real deduction - a line that contradicts itself on the bill.
 */
function discountLabel(d: AppliedDiscount): string {
  return Number(d.percentOff) > 0 ? `${d.name} (${d.percentOff}%)` : d.name;
}

export function BillSummary({
  quote,
  isStale,
  quoteError,
  canRemoveDiscounts,
  onRemoveDiscount,
  onRestoreDiscount,
  paymentMethod,
  onPaymentMethodChange,
  split,
  onSplitChange,
  backdate,
  onBackdateChange,
  canBackdate,
  onGenerate,
  isGenerating,
  generateError,
  priceChanged,
  onAcceptNewPrice,
  blockedReason,
}: {
  quote: Quote | undefined;
  isStale: boolean;
  quoteError: unknown;
  canRemoveDiscounts: boolean;
  onRemoveDiscount: (ruleId: string) => void;
  onRestoreDiscount: (ruleId: string) => void;
  paymentMethod: PaymentMethod;
  onPaymentMethodChange: (method: PaymentMethod) => void;
  /** Non-null while the receptionist is splitting this bill across methods. */
  split: SplitDraft | null;
  onSplitChange: (split: SplitDraft | null) => void;
  /** Non-null when a MISSED bill is being entered for an earlier date. */
  backdate: Backdate | null;
  onBackdateChange: (value: Backdate | null) => void;
  /** Staff cannot enter a bill for an earlier date - the server refuses it. */
  canBackdate: boolean;
  onGenerate: () => void;
  isGenerating: boolean;
  generateError: unknown;
  /** Set when the server refused because the total moved under us. */
  priceChanged: Quote | null;
  onAcceptNewPrice: () => void;
  /** Why the bill cannot be generated yet, if it cannot. */
  blockedReason: string | null;
}) {
  return (
    <Card className="sticky top-6 p-5">
      <h2 className="text-[0.95rem] font-semibold text-cream">Bill Summary</h2>

      {quoteError ? (
        <div className="mt-4">
          <ErrorNote error={quoteError} />
        </div>
      ) : !quote ? (
        <p className="mt-4 text-sm text-dim">
          Add a service or product to see the total.
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          <Line label="Subtotal" value={formatMoney(quote.subtotal)} />

          {/*
            * Benefits are shown ABOVE the discounts and worded differently on
            * purpose. An allowance is something the customer bought; a
            * discount is something the salon gave away. Merging them would
            * misreport both to the owner and misexplain the bill to the
            * customer.
            */}
          {Number(quote.benefitTotal) > 0 && (
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-dim">Membership benefits</span>
              <span className="tabular shrink-0 text-gold">
                −{formatMoney(quote.benefitTotal)}
              </span>
            </div>
          )}

          {quote.appliedDiscounts.map((d) => (
            <div
              key={d.ruleId ?? d.name}
              className="flex items-start justify-between gap-3 text-sm"
            >
              <span className="min-w-0 text-dim">
                <span className="block truncate">{discountLabel(d)}</span>
                {/* Membership discounts are never removable. Off-peak and
                    seasonal are - the receptionist is the final authority. */}
                {d.removable && canRemoveDiscounts && d.ruleId && (
                  <button
                    type="button"
                    onClick={() => onRemoveDiscount(d.ruleId!)}
                    className="text-xs text-muted underline-offset-4 hover:text-gold hover:underline"
                  >
                    Remove
                  </button>
                )}
              </span>
              <span className="tabular shrink-0 text-success">
                −{formatMoney(d.amount)}
              </span>
            </div>
          ))}

          {/* Discounts are opt-in, so these are the ones AVAILABLE but not
              given. Applying is one click; nothing comes off by itself. */}
          {quote.removedDiscounts.length > 0 && (
            <p className="pt-1 text-[0.7rem] font-semibold tracking-wider text-gold/75 uppercase">
              Available, not applied
            </p>
          )}

          {/* Only one rule discount may apply to a bill, so applying one of
              these swaps it for the current one rather than stacking. Said
              here because the button otherwise looks like it adds. */}
          {quote.removedDiscounts.length > 0 &&
            quote.appliedDiscounts.some((d) => d.ruleId) && (
              <p className="text-[0.7rem] leading-snug text-dim">
                Only one discount applies to a bill. This replaces the current
                one.
              </p>
            )}
          {quote.removedDiscounts.map((d) => (
            <div
              key={d.ruleId ?? d.name}
              className="flex items-start justify-between gap-3 text-sm"
            >
              <span className="min-w-0 text-dim">
                <span className="block truncate">{discountLabel(d)}</span>
                {d.ruleId && (
                  <button
                    type="button"
                    onClick={() => onRestoreDiscount(d.ruleId!)}
                    className="rounded border border-gold/40 px-2 py-0.5 text-xs font-medium text-gold hover:bg-gold-wash"
                  >
                    Apply
                  </button>
                )}
              </span>
              <span className="tabular shrink-0 text-dim">
                −{formatMoney(d.amount)}
              </span>
            </div>
          ))}

          <div className="flex items-baseline justify-between border-t border-line pt-3">
            <span className="text-base font-semibold text-cream">Total</span>
            <span className="tabular text-2xl font-bold text-gold">
              {formatMoney(quote.total)}
            </span>
          </div>

          {/*
            * TIPS SIT BELOW THE TOTAL, OUTSIDE IT.
            *
            * The bill total is what the salon charged and must not move when a
            * tip is entered. But the person taking the money needs ONE figure
            * to ask for, so the amount collected is spelled out here rather
            * than left to be added up at the counter.
            *
            * The whole block disappears on an untipped bill, which is most of
            * them - the panel is unchanged for anyone not using this.
            */}
          {Number(quote.tipTotal) > 0 && (
            <div className="space-y-2 rounded-lg border border-line bg-card-hover px-3.5 py-2.5">
              <div className="flex items-baseline justify-between text-sm">
                <span className="text-dim">Tip (not part of the bill)</span>
                <span className="tabular shrink-0 text-cream">
                  {formatMoney(quote.tipTotal)}
                </span>
              </div>
              <div className="flex items-baseline justify-between border-t border-line-soft pt-2">
                <span className="text-sm font-semibold text-cream">
                  Collect from customer
                </span>
                <span className="tabular shrink-0 text-lg font-bold text-cream">
                  {formatMoney(quote.amountCollected)}
                </span>
              </div>
            </div>
          )}

          {/*
            * The unlock prompt. The single most useful thing on this panel for
            * a Royal member: it turns "not eligible" into a concrete, closeable
            * gap the receptionist can offer to fill.
            */}
          {quote.billDiscount?.available &&
            !quote.billDiscount.applied &&
            Number(quote.billDiscount.shortfall) > 0 && (
              <p className="flex items-start gap-2 rounded-lg border border-gold/35 bg-gold-wash px-3.5 py-2.5 text-xs leading-relaxed text-cream">
                <Sparkles
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-gold"
                  aria-hidden="true"
                />
                <span>
                  {formatMoney(quote.billDiscount.shortfall)} more to unlock
                  their {formatMoney(quote.billDiscount.amount)} member benefit
                  It applies on a bill of{" "}
                  {formatMoney(quote.billDiscount.minTotal)} or more.
                </span>
              </p>
            )}

          {/* Never let a stale figure pass as final while a newer basket is
              still being priced. */}
          {isStale && (
            <p className="flex items-center gap-1.5 text-xs text-dim">
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              Recalculating…
            </p>
          )}
        </div>
      )}

      <div className="mt-6 space-y-4">
        <PaymentPicker
          total={quote?.total ?? ""}
          method={paymentMethod}
          onMethodChange={onPaymentMethodChange}
          split={split}
          onSplitChange={onSplitChange}
        />

        {canBackdate && (
          <div className="border-t border-line-soft pt-4">
            <BackdateField value={backdate} onChange={onBackdateChange} />
          </div>
        )}
      </div>

      {priceChanged ? (
        <div className="mt-5 space-y-3 rounded-lg border border-warning/45 bg-warning-wash p-4">
          <p className="flex items-center gap-2 text-sm font-medium text-cream">
            <AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" />
            The price changed
          </p>
          <p className="text-xs leading-relaxed text-dim">
            A discount window closed while this bill was open. Check the new
            total with the customer before charging.
          </p>
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-dim">New total</span>
            <span className="tabular text-xl font-bold text-gold">
              {formatMoney(priceChanged.total)}
            </span>
          </div>
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            onClick={onAcceptNewPrice}
          >
            Charge {formatMoney(priceChanged.total)}
          </Button>
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          <ErrorNote error={generateError} />

          <Button
            variant="primary"
            size="lg"
            className="w-full"
            onClick={onGenerate}
            disabled={!quote || isStale || isGenerating || !!blockedReason}
          >
            {isGenerating
              ? "Generating…"
              : backdate
                ? "Save missed bill"
                : "Generate Bill"}
          </Button>

          {blockedReason && (
            <p className="text-center text-xs text-warning">{blockedReason}</p>
          )}
        </div>
      )}
    </Card>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between text-sm">
      <span className="text-dim">{label}</span>
      <span className="tabular text-cream">{value}</span>
    </div>
  );
}
