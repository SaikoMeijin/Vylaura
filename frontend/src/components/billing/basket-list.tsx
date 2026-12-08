"use client";

import { CopyPlus, Minus, Plus, Trash2 } from "lucide-react";
import { formatMoney } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import type { BasketEntry } from "@/hooks/use-basket";
import type { StaffOption } from "@/types/staff";
import type { Quote } from "@/types/billing";

export function BasketList({
  entries,
  staff,
  quote,
  memberBenefitsLeft,
  onPatch,
  onDuplicate,
  onRemove,
}: {
  entries: BasketEntry[];
  staff: StaffOption[];
  /** So a line can show what its benefit actually covered. */
  quote: Quote | undefined;
  /** Null when the customer holds no live membership. */
  memberBenefitsLeft: {
    haircuts: number;
    standard: number;
    premium: number;
  } | null;
  onPatch: (key: string, changes: Partial<BasketEntry>) => void;
  onDuplicate: (key: string) => void;
  onRemove: (key: string) => void;
}) {
  if (entries.length === 0) {
    return (
      <Card>
        <EmptyState
          title="Nothing on this bill yet"
          hint="Pick a service, combo or product from the menu to start."
        />
      </Card>
    );
  }

  return (
    <Card className="divide-y divide-line-soft">
      {entries.map((entry) => (
        <BasketRow
          key={entry.key}
          entry={entry}
          staff={staff}
          quote={quote}
          memberBenefitsLeft={memberBenefitsLeft}
          onPatch={onPatch}
          onDuplicate={onDuplicate}
          onRemove={onRemove}
        />
      ))}
    </Card>
  );
}

function BasketRow({
  entry,
  staff,
  quote,
  memberBenefitsLeft,
  onPatch,
  onDuplicate,
  onRemove,
}: {
  entry: BasketEntry;
  staff: StaffOption[];
  quote: Quote | undefined;
  memberBenefitsLeft: {
    haircuts: number;
    standard: number;
    premium: number;
  } | null;
  onPatch: (key: string, changes: Partial<BasketEntry>) => void;
  onDuplicate: (key: string) => void;
  onRemove: (key: string) => void;
}) {
  const isProduct = entry.type === "product";
  const isMembership = entry.type === "membership";
  /** Nothing to assign on a product or a plan - nobody performs either. */
  const needsAssignment = !isProduct && !isMembership;

  const name =
    entry.type === "service"
      ? entry.service.name
      : entry.type === "combo"
        ? entry.combo.name
        : entry.type === "membership"
          ? `${entry.plan.name} Membership`
          : entry.product.name;

  const listPrice =
    entry.type === "service"
      ? entry.service.price
      : entry.type === "combo"
        ? entry.combo.comboPrice
        : entry.type === "membership"
          ? entry.plan.price
          : entry.product.sellingPrice;

  const variable = entry.type === "service" && entry.service.isPriceVariable;

  /*
   * The tip as typed, and what it is worth.
   *
   * "0" renders as an EMPTY box: the default is no tip, and showing a literal
   * zero in every field makes the receptionist read it as something they have
   * to clear before typing.
   */
  const tipValue =
    entry.type === "service" || entry.type === "combo"
      ? entry.tip === "0"
        ? ""
        : entry.tip
      : "";
  const tipPaise = Math.round((Number(tipValue) || 0) * 100);
  const tipStaffId =
    entry.type === "service" || entry.type === "combo" ? entry.staffId : null;

  const needsStaff = needsAssignment && !entry.staffId;
  const needsPrice = variable && !entry.unitPrice;

  /*
   * Which benefit, if any, this service is eligible for - and whether the
   * customer still has one of that kind left.
   *
   * Mirrors the priority the server uses (haircut, then standard, then
   * premium) so the label matches what actually gets spent. The server is what
   * decides; this only decides whether to offer the tick.
   */
  const eligibleBenefit = (() => {
    if (entry.type !== "service" || !memberBenefitsLeft) return null;
    const s = entry.service;
    if (s.isBasicHaircut && memberBenefitsLeft.haircuts > 0) {
      return { kind: "haircut" as const, label: "Free basic haircut" };
    }
    if (s.inStandardPool && memberBenefitsLeft.standard > 0) {
      return { kind: "standard" as const, label: "Use a standard benefit" };
    }
    if (s.inPremiumPool && memberBenefitsLeft.premium > 0) {
      return { kind: "premium" as const, label: "Use a premium benefit" };
    }
    return null;
  })();

  /* What the server actually covered, once the quote comes back. */
  const covered = quote?.lines.find(
    (l) =>
      entry.type === "service" &&
      l.serviceId === entry.service.id &&
      l.comboId === null &&
      Number(l.benefitAmount) > 0,
  );

  return (
    <div className="p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-cream">{name}</p>
          <p className="text-xs text-dim">
            {entry.type === "combo"
              ? `Combo · ${entry.combo.services.length} services`
              : entry.type === "product"
                ? "Product"
                : entry.type === "membership"
                  ? `Membership · ${entry.plan.durationDays} days`
                  : "Service"}
            {!variable && ` · ${formatMoney(listPrice)}`}
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-line">
          <button
            type="button"
            aria-label={
              entry.quantity === 1
                ? `Remove ${name}`
                : `Reduce quantity of ${name}`
            }
            /* At one, the next step down is zero - so take the line off the
               bill rather than refusing to move. Clamping at 1 left the
               receptionist tapping a button that did nothing. */
            onClick={() =>
              entry.quantity === 1
                ? onRemove(entry.key)
                : onPatch(entry.key, {
                    quantity: entry.quantity - 1,
                  } as Partial<BasketEntry>)
            }
            className="px-2.5 py-2 text-dim hover:text-cream"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="tabular w-6 text-center text-sm text-cream">
            {entry.quantity}
          </span>
          <button
            type="button"
            aria-label={`Increase quantity of ${name}`}
            onClick={() =>
              onPatch(entry.key, {
                quantity: entry.quantity + 1,
              } as Partial<BasketEntry>)
            }
            className="px-2.5 py-2 text-dim hover:text-cream"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Same item, second stylist. Quantity cannot express that, because
            commission is calculated per line. */}
        {needsAssignment && (
          <button
            type="button"
            title="Add another for a different stylist"
            aria-label={`Add another ${name} for a different stylist`}
            onClick={() => onDuplicate(entry.key)}
            className="rounded-lg p-2 text-dim transition-colors hover:bg-card-hover hover:text-gold"
          >
            <CopyPlus className="h-4 w-4" />
          </button>
        )}

        <button
          type="button"
          aria-label={`Remove ${name}`}
          onClick={() => onRemove(entry.key)}
          className="rounded-lg p-2 text-dim transition-colors hover:bg-error-wash hover:text-error"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {needsAssignment && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {/*
           * Staff is required by this app even though the API accepts null.
           * A line with no staff pays no commission and vanishes from the
           * leaderboard, and nothing downstream ever reports it.
           */}
          <label className="block">
            <span className="sr-only">Staff for {name}</span>
            <Select
              value={entry.staffId ?? ""}
              aria-invalid={needsStaff}
              onChange={(e) =>
                onPatch(entry.key, {
                  staffId: e.target.value || null,
                } as Partial<BasketEntry>)
              }
              className={needsStaff ? "border-warning/60" : undefined}
            >
              <option value="">Select staff…</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </label>

          {variable && (
            <label className="block">
              <span className="sr-only">Price for {name}</span>
              <Input
                type="text"
                inputMode="decimal"
                aria-invalid={needsPrice}
                placeholder={`Price (min ${formatMoney(listPrice)})`}
                value={entry.type === "service" ? entry.unitPrice : ""}
                onChange={(e) =>
                  onPatch(entry.key, {
                    unitPrice: e.target.value,
                  } as Partial<BasketEntry>)
                }
                  className={`tabular ${needsPrice ? "border-warning/60" : ""}`}
              />
            </label>
          )}

          {/*
            * THE TIP BOX. Empty by default, and it stays that way unless
            * somebody types in it.
            *
            * A tip is not part of the bill - it is not in the subtotal, not
            * discounted, and not in the commission base - so this is
            * deliberately a quiet field beside the line rather than a step in
            * the flow. It sits next to the staff selector because the tip
            * belongs to whoever is chosen there.
            */}
          <label className="block">
            <span className="sr-only">Tip for {name}</span>
            <Input
              type="text"
              inputMode="decimal"
              placeholder="Tip (optional)"
              value={tipValue}
              onChange={(e) =>
                onPatch(entry.key, {
                  // Kept as typed so a half-entered "1" is not rewritten
                  // under the cursor. tipField() in use-basket normalises it
                  // on the way to the server.
                  tip: e.target.value,
                } as Partial<BasketEntry>)
              }
              className="tabular"
            />
          </label>
        </div>
      )}

      {/* Confirms what will actually be added on top of the bill, because the
          total above deliberately does not move when a tip is typed. */}
      {tipPaise > 0 && (
        <p className="mt-2 text-xs text-dim">
          {formatMoney((tipPaise / 100).toFixed(2))} tip for{" "}
          {staff.find((s) => s.id === tipStaffId)?.name ?? "this stylist"} -
          collected on top of the bill, not part of the total.
        </p>
      )}

      {/*
        * Spending a benefit is DELIBERATE, never automatic.
        *
        * The customer paid for these and it is theirs to decide when to use
        * one - a till that spent a free haircut the moment a member sat down
        * would burn a benefit on a Rs 169 cut they were happy to pay for.
        */}
      {eligibleBenefit && (
        <label className="mt-3 flex items-start gap-2.5 rounded-lg border border-gold/30 bg-gold-wash px-3.5 py-2.5">
          <input
            type="checkbox"
            checked={entry.type === "service" && entry.useBenefit}
            onChange={(e) =>
              onPatch(entry.key, {
                useBenefit: e.target.checked,
              } as Partial<BasketEntry>)
            }
            className="mt-0.5 h-4 w-4 accent-[#d4af37]"
          />
          <span className="min-w-0 text-xs">
            <span className="block font-medium text-cream">
              {eligibleBenefit.label}
            </span>
            <span className="block text-dim">
              {covered
                ? `Membership covers ${formatMoney(covered.benefitAmount)}${
                    Number(covered.lineTotal) > 0
                      ? `, customer pays ${formatMoney(covered.lineTotal)}`
                      : ", nothing to pay"
                  }`
                : "Covers up to the allowance for this tier; anything above it is paid as normal."}
            </span>
          </span>
        </label>
      )}

      {(needsStaff || needsPrice) && (
        <p className="mt-2 text-xs text-warning">
          {needsStaff && needsPrice
            ? "Choose who is doing this and enter the price."
            : needsStaff
              ? "Choose who is doing this. Commission depends on it."
              : `Enter a price. This service starts at ${formatMoney(listPrice)}.`}
        </p>
      )}
    </div>
  );
}
