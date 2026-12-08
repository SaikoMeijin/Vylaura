"use client";

import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "./motion";

/**
 * One service line and two options, with every figure recalculated live.
 *
 * Mirrors the backend pricing engine's order of operations exactly, in paise,
 * because this is where a salon owner is invited to check our arithmetic:
 *
 *   1. the membership allowance comes off first,
 *   2. a rule discount applies to what is LEFT,
 *   3. commission is taken on the line after the discount but BEFORE the
 *      allowance - the staff member did the work either way.
 *
 * No tip: a tip is the customer's choice, not part of the bill or the
 * commission base, so it has no place in an example of how a bill is priced.
 */

const GROSS = 200000; // Rs 2,000.00
const ALLOWANCE = 50000; // Rs 500.00
const DISCOUNT_PERCENT = 10;
const COMMISSION_PERCENT = 5;

const inr = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const rupees = (paise: number) => `₹${inr.format(paise / 100)}`;

export function CommissionDemo() {
  const [member, setMember] = useState(true);
  const [offPeak, setOffPeak] = useState(true);

  const benefit = member ? ALLOWANCE : 0;
  const remaining = GROSS - benefit;
  const discount = offPeak ? Math.round((remaining * DISCOUNT_PERCENT) / 100) : 0;
  const total = remaining - discount;
  const commissionBase = GROSS - discount;
  const commission = Math.round((commissionBase * COMMISSION_PERCENT) / 100);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.15fr] lg:gap-10">
      <div className="space-y-3">
        <div className="rounded-xl border border-line bg-card px-5 py-4">
          <p className="text-xs tracking-[0.18em] text-muted uppercase">Service</p>
          <p className="mt-1 text-lg text-cream">Global Hair Colour</p>
          <p className="text-sm text-dim">
            Meera · price ₹2,000.00 · commission {COMMISSION_PERCENT}%
          </p>
        </div>

        <Toggle
          on={member}
          onChange={setMember}
          title="Membership allowance"
          detail="₹500.00 hair colour allowance on the customer's plan"
        />
        <Toggle
          on={offPeak}
          onChange={setOffPeak}
          title="Off-peak discount"
          detail="10%, applied to the amount after the allowance"
        />
      </div>

      <div
        className="relative overflow-hidden rounded-2xl border border-gold/25 p-6 sm:p-7"
        style={{
          background:
            "linear-gradient(160deg, rgba(38,34,24,0.9) 0%, rgba(14,13,11,0.96) 70%)",
        }}
      >
        <div
          aria-hidden="true"
          className="absolute -top-24 -right-24 h-64 w-64 rounded-full opacity-60 blur-3xl"
          style={{ background: "radial-gradient(circle, rgba(212,175,55,0.3), transparent 70%)" }}
        />

        <dl className="relative space-y-3 text-sm" aria-live="polite">
          <Line label="Price" value={GROSS} />
          <Line label="Membership allowance" value={-benefit} muted={!member} tone="gold" />
          <Line
            label={`Off-peak discount (${DISCOUNT_PERCENT}%)`}
            value={-discount}
            muted={!offPeak}
            tone="green"
          />
          <div className="border-t border-gold/25 pt-3">
            <Line label="Customer pays" value={total} big />
          </div>
        </dl>

        <div className="relative mt-6 grid grid-cols-2 gap-3">
          <Stat label="Commission base" value={commissionBase} />
          <Stat label={`Commission (${COMMISSION_PERCENT}%)`} value={commission} gold />
        </div>

        <p className="relative mt-5 text-xs leading-relaxed text-dim">
          Commission is calculated on the price after discounts. A membership
          allowance does not reduce it, because the customer has already paid
          for the allowance as part of their plan.
        </p>
      </div>
    </div>
  );
}

function Toggle({
  on,
  onChange,
  title,
  detail,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  title: string;
  detail: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={`flex w-full items-center justify-between gap-4 rounded-xl border px-5 py-4 text-left transition-all duration-300 ${
        on ? "border-gold/50 bg-gold-wash" : "border-line bg-card hover:bg-card-hover"
      }`}
    >
      <span>
        <span className="block text-sm font-medium text-cream">{title}</span>
        <span className="block text-xs text-dim">{detail}</span>
      </span>
      <span
        aria-hidden="true"
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-300 ${
          on ? "bg-gold" : "bg-line"
        }`}
      >
        <span
          className="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-black transition-transform duration-300"
          style={{ transform: on ? "translateX(20px)" : "translateX(0)" }}
        />
      </span>
    </button>
  );
}

function Line({
  label,
  value,
  muted = false,
  big = false,
  tone,
}: {
  label: string;
  value: number;
  muted?: boolean;
  big?: boolean;
  tone?: "gold" | "green";
}) {
  const colour = tone === "green" ? "text-success" : tone === "gold" ? "text-gold" : "text-cream";
  return (
    <div
      className="flex items-baseline justify-between gap-4 transition-opacity duration-300"
      style={{ opacity: muted ? 0.3 : 1 }}
    >
      <dt className={big ? "text-xs tracking-[0.18em] text-muted uppercase" : "text-dim"}>
        {label}
      </dt>
      <dd
        className={`tabular ${big ? "font-display text-3xl font-semibold text-gold" : colour}`}
      >
        <Tween paise={value} />
      </dd>
    </div>
  );
}

function Stat({ label, value, gold = false }: { label: string; value: number; gold?: boolean }) {
  return (
    <div className="rounded-xl border border-line bg-black/50 px-4 py-3">
      <p className="text-[0.7rem] text-dim">{label}</p>
      <p className={`tabular mt-0.5 text-xl font-semibold ${gold ? "text-gold" : "text-cream"}`}>
        <Tween paise={value} />
      </p>
    </div>
  );
}

/** Moves a money figure from its previous value to the new one. */
function Tween({ paise }: { paise: number }) {
  const [shown, setShown] = useState(paise);
  const from = useRef(paise);

  useEffect(() => {
    if (prefersReducedMotion()) {
      setShown(paise);
      from.current = paise;
      return;
    }
    const start = performance.now();
    const origin = from.current;
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 450);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(origin + (paise - origin) * eased);
      setShown(next);
      from.current = next;
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [paise]);

  return <>{shown < 0 ? `−${rupees(-shown)}` : rupees(shown)}</>;
}
