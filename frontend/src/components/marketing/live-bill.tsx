"use client";

import { useEffect, useState } from "react";
import { prefersReducedMotion } from "./motion";

/**
 * The hero: a bill that fills in, is paid, and starts over.
 *
 * The figures follow the real pricing rules, so a salon owner who checks the
 * arithmetic finds it right: a 10% off-peak discount on every line, and
 * commission at 5% of each SERVICE line after that discount, none on the
 * product.
 *
 *   450 + 2,400 + 850 = 3,700 subtotal, less 370 = 3,330 total
 *   Priya 5% x 405 = 20.25, Arjun 5% x 2,160 = 108.00
 *
 * The invoice number has the real shape: branch code, hyphen, six-digit
 * per-branch counter - what next_invoice_number() produces.
 */

const LINES = [
  { name: "Haircut & Styling", who: "Priya", amount: "450.00" },
  { name: "Keratin Treatment", who: "Arjun", amount: "2,400.00" },
  { name: "Argan Hair Serum", who: "Product", amount: "850.00" },
] as const;

/* How long the bill rests on each step before moving to the next. */
const STEPS_MS = [700, 650, 650, 650, 900, 900, 1100, 3800];
const LAST = STEPS_MS.length - 1;

export function LiveBill() {
  // Starts on the finished bill: that is what a crawler, a no-script visitor
  // and a reduced-motion visitor see. The loop begins from there.
  const [phase, setPhase] = useState(LAST);

  useEffect(() => {
    if (prefersReducedMotion()) return;
    const id = setTimeout(
      () => setPhase((p) => (p >= LAST ? 0 : p + 1)),
      STEPS_MS[phase],
    );
    return () => clearTimeout(id);
  }, [phase]);

  const linesShown = Math.min(phase, LINES.length);
  const showDiscount = phase >= 4;
  const showTotal = phase >= 5;
  const paid = phase >= 6;

  return (
    <div className="relative my-14">
      <div
        role="img"
        aria-label="An example Vylaura bill: three items, a 10% off-peak discount, a total of 3,330 rupees paid by UPI, and the commission for each staff member."
        className="vy-float relative w-full max-w-[22rem] rounded-2xl border border-gold/50 p-5 sm:p-6"
        style={{
          background:
            "linear-gradient(165deg, rgba(43,40,34,0.95) 0%, rgba(24,23,20,0.97) 60%, rgba(14,14,12,0.98) 100%)",
        }}
      >
        <p className="text-[0.65rem] tracking-[0.2em] text-muted uppercase">Invoice</p>
        <p className="font-mono text-sm text-cream">HYD01-000421</p>

        <div className="mt-5 min-h-[9.5rem] space-y-3">
          {LINES.map((line, i) => (
            <div
              key={line.name}
              className="flex items-start justify-between gap-3 transition-all duration-500 ease-out"
              style={{
                opacity: i < linesShown ? 1 : 0,
                transform: i < linesShown ? "translateX(0)" : "translateX(-10px)",
              }}
            >
              <div className="min-w-0">
                <p className="truncate text-sm text-cream">{line.name}</p>
                <p className="text-xs text-dim">{line.who}</p>
              </div>
              <p className="tabular text-sm text-cream">₹{line.amount}</p>
            </div>
          ))}
        </div>

        <div className="mt-4 space-y-2 border-t border-line pt-4 text-sm">
          <Row label="Subtotal" value="₹3,700.00" shown={linesShown === LINES.length} />
          <Row
            label="Off-peak (10%)"
            value="−₹370.00"
            shown={showDiscount}
            valueClass="text-success"
          />
        </div>

        <div
          className="mt-4 flex items-end justify-between border-t border-gold/25 pt-4 transition-opacity duration-500"
          style={{ opacity: showTotal ? 1 : 0.15 }}
        >
          <span className="text-xs tracking-[0.18em] text-muted uppercase">Total</span>
          <span className="font-display text-3xl font-semibold text-gold tabular">
            ₹3,330.00
          </span>
        </div>

        <div className="mt-4 h-9">
          <div
            className="flex h-full items-center justify-center gap-2 rounded-lg border text-sm font-medium transition-all duration-500"
            style={{
              opacity: paid ? 1 : 0,
              transform: paid ? "scale(1)" : "scale(0.94)",
              borderColor: "rgba(16,185,129,0.4)",
              background: "rgba(16,40,31,0.8)",
              color: "#6ee7b7",
            }}
          >
            <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden="true">
              <path
                fillRule="evenodd"
                d="M16.7 5.3a1 1 0 0 1 0 1.4l-8 8a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.4L8 12.58l7.3-7.3a1 1 0 0 1 1.4 0Z"
                clipRule="evenodd"
              />
            </svg>
            Paid by UPI
          </div>
        </div>
      </div>

      {/* Commission and stock, shown once the bill is paid. Placed above and
          below the card, never over it, so no figure is covered. */}
      <Chip
        shown={paid}
        className="-top-14 right-2 sm:-right-8"
        delay={150}
        label="Commission · Priya"
        value="+₹20.25"
      />
      <Chip
        shown={paid}
        className="-bottom-14 left-2 sm:-left-10"
        delay={400}
        label="Commission · Arjun"
        value="+₹108.00"
      />
      <Chip
        shown={paid}
        className="-bottom-14 right-2 sm:-right-6"
        delay={650}
        label="Stock · Argan Hair Serum"
        value="−1"
        tone="dim"
      />
    </div>
  );
}

function Row({
  label,
  value,
  shown,
  valueClass = "text-cream",
}: {
  label: string;
  value: string;
  shown: boolean;
  valueClass?: string;
}) {
  return (
    <div
      className="flex justify-between transition-opacity duration-500"
      style={{ opacity: shown ? 1 : 0 }}
    >
      <span className="text-dim">{label}</span>
      <span className={`tabular ${valueClass}`}>{value}</span>
    </div>
  );
}

function Chip({
  shown,
  className,
  delay,
  label,
  value,
  tone = "gold",
}: {
  shown: boolean;
  className: string;
  delay: number;
  label: string;
  value: string;
  tone?: "gold" | "dim";
}) {
  return (
    <div
      aria-hidden="true"
      className={`absolute rounded-xl border border-gold/30 bg-black/85 px-3 py-2 shadow-2xl backdrop-blur transition-all duration-500 ease-out ${className}`}
      style={{
        opacity: shown ? 1 : 0,
        transform: shown ? "translateY(0) scale(1)" : "translateY(8px) scale(0.95)",
        transitionDelay: shown ? `${delay}ms` : "0ms",
      }}
    >
      <p className="text-[0.62rem] tracking-wide text-dim">{label}</p>
      <p
        className={`tabular text-sm font-semibold ${tone === "gold" ? "text-gold" : "text-cream"}`}
      >
        {value}
      </p>
    </div>
  );
}
