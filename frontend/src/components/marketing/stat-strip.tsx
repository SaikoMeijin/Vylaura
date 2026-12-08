"use client";

import { useCountUp, useInView } from "./motion";

/**
 * Three facts about the product, counted up as they scroll into view.
 *
 * Deliberately no customer counts or revenue claims: every figure here is a
 * property of the software that stays true however many salons use it.
 */
const STATS = [
  { value: 4, label: "User roles: Super Owner, Owner, Receptionist and Staff" },
  { value: 3, label: "Payment methods on a single bill: cash, UPI and card" },
  { value: 0, label: "Passwords. Everyone signs in with their Google account" },
];

export function StatStrip() {
  const { ref, inView } = useInView<HTMLDivElement>(0.4);
  return (
    <div
      ref={ref}
      className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-3"
    >
      {STATS.map((s) => (
        <Stat key={s.label} {...s} active={inView} />
      ))}
    </div>
  );
}

function Stat({ value, label, active }: { value: number; label: string; active: boolean }) {
  const n = useCountUp(value, active, 1400);
  return (
    <div className="bg-black px-5 py-7 sm:px-7">
      <p className="vy-gold-text font-display text-5xl font-semibold tabular">{Math.round(n)}</p>
      <p className="mt-2 text-sm leading-snug text-dim">{label}</p>
    </div>
  );
}
