"use client";

import { useState } from "react";
import { useInView } from "./motion";

/**
 * A miniature of the franchise view: pick a branch and see its leaderboard.
 *
 * Every branch has its OWN staff, as in the product - a stylist belongs to one
 * branch. "All branches" is the franchise owner's view: the top performers
 * across every branch, each labelled with where they work. Sample figures,
 * labelled as such on the page.
 */

type Stylist = { name: string; branch: string; revenue: number };

const STAFF: Stylist[] = [
  { name: "Arjun", branch: "Banjara Hills", revenue: 188500 },
  { name: "Priya", branch: "Banjara Hills", revenue: 162000 },
  { name: "Sana", branch: "Banjara Hills", revenue: 121900 },
  { name: "Rohan", branch: "Banjara Hills", revenue: 98200 },
  { name: "Meera", branch: "Kondapur", revenue: 173000 },
  { name: "Kabir", branch: "Kondapur", revenue: 141400 },
  { name: "Divya", branch: "Kondapur", revenue: 128000 },
  { name: "Imran", branch: "Kondapur", revenue: 102000 },
  { name: "Neha", branch: "Gachibowli", revenue: 134500 },
  { name: "Vikram", branch: "Gachibowli", revenue: 117800 },
  { name: "Anjali", branch: "Gachibowli", revenue: 90600 },
  { name: "Farhan", branch: "Gachibowli", revenue: 76300 },
];

const ALL = "All branches";
const BRANCHES = [ALL, "Banjara Hills", "Kondapur", "Gachibowli"];

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

function rankFor(branch: string): Stylist[] {
  const pool = branch === ALL ? STAFF : STAFF.filter((s) => s.branch === branch);
  return [...pool].sort((a, b) => b.revenue - a.revenue).slice(0, 5);
}

export function BranchBoard() {
  const [branch, setBranch] = useState(ALL);
  const { ref, inView } = useInView<HTMLDivElement>(0.3);

  const ranked = rankFor(branch);
  const top = ranked[0]!.revenue;

  return (
    <div ref={ref} className="rounded-2xl border border-line bg-card p-5 sm:p-7">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Branch">
        {BRANCHES.map((b) => (
          <button
            key={b}
            type="button"
            role="tab"
            aria-selected={b === branch}
            onClick={() => setBranch(b)}
            className={`rounded-full border px-3.5 py-1.5 text-xs transition-all duration-300 ${
              b === branch
                ? "border-gold bg-gold text-black"
                : "border-line text-dim hover:border-gold/50 hover:text-cream"
            }`}
          >
            {b}
          </button>
        ))}
      </div>

      {/* Keyed on the branch, so each switch replays the entrance: the rows
          are different people, not the same people re-sorted. */}
      <div key={branch} className="mt-6 space-y-2.5">
        {ranked.map((s, rank) => (
          <div
            key={s.name}
            className={inView ? "vy-row-in flex items-center gap-3" : "flex items-center gap-3 opacity-0"}
            style={{ animationDelay: `${rank * 70}ms` }}
          >
            <span
              className={`w-5 text-center font-display text-lg ${rank === 0 ? "text-gold" : "text-dim"}`}
            >
              {rank + 1}
            </span>
            <span className="w-24 min-w-0 shrink-0">
              <span className="block truncate text-sm text-cream">{s.name}</span>
              {branch === ALL && (
                <span className="block truncate text-[0.65rem] text-dim">{s.branch}</span>
              )}
            </span>
            <div className="relative h-8 flex-1 overflow-hidden rounded-md bg-black/60">
              <div
                className={`absolute inset-y-0 left-0 rounded-md ${inView ? "vy-bar" : "scale-x-0"}`}
                style={{
                  width: `${Math.max(8, (s.revenue / top) * 100)}%`,
                  animationDelay: `${120 + rank * 90}ms`,
                  background:
                    rank === 0
                      ? "linear-gradient(90deg, #9a7f28 0%, #d4af37 70%, #f2d77a 100%)"
                      : "linear-gradient(90deg, rgba(212,175,55,0.18) 0%, rgba(212,175,55,0.45) 100%)",
                }}
              />
              <span className="tabular absolute inset-y-0 right-2.5 flex items-center text-xs text-cream">
                ₹{inr.format(s.revenue)}
              </span>
            </div>
          </div>
        ))}
      </div>

      <p className="mt-4 text-xs text-dim">Sample data. Service revenue this month.</p>
    </div>
  );
}
