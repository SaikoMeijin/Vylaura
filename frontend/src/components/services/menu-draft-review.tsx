"use client";

import { Input } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { ErrorNote } from "@/components/ui/states";
import type { DraftService } from "@/hooks/use-menu-import";

/**
 * The confirmation gate a menu passes through before anything is written.
 *
 * SHARED BY BOTH IMPORTS ON PURPOSE. An owner brings their own price list in
 * from the Services page; Vylaura brings one in during onboarding, when the
 * list arrives by email before the owner has ever signed in. The two differ
 * only in who is typing, so the rules for what may be committed live here once.
 *
 * Written twice, the copy used less often is the one that rots, and the failure
 * is silent: an import that gets a price wrong does not error, it produces a
 * plausible catalogue that overcharges every customer until somebody notices.
 */

const PRICE = /^\d{1,8}(\.\d{1,2})?$/;

/**
 * Recomputed from what is ON SCREEN, not from what the server said when it
 * parsed the file. The whole point of the review step is that a bad row can be
 * corrected here and then committed.
 */
export function blockingProblems(rows: DraftService[]): string[] {
  const noName = rows.filter((r) => !r.name.trim()).length;
  const noPrice = rows.filter((r) => !PRICE.test(r.price)).length;

  return [
    noName > 0 ? `${noName} row(s) have no service name.` : "",
    noPrice > 0 ? `${noPrice} row(s) have no valid price.` : "",
  ].filter(Boolean);
}

export function MenuDraftReview({
  rows,
  issues,
  onEdit,
  onStartOver,
  onCancel,
  onConfirm,
  isPending,
  error,
}: {
  rows: DraftService[];
  issues: string[];
  onEdit: (index: number, patch: Partial<DraftService>) => void;
  onStartOver: () => void;
  onCancel: () => void;
  onConfirm: (rows: Omit<DraftService, "warning">[]) => void;
  isPending: boolean;
  error: unknown;
}) {
  const blocking = blockingProblems(rows);

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm text-cream">
          {rows.length} service{rows.length === 1 ? "" : "s"} found. Check the
          prices, fix anything flagged, then confirm.
        </p>
        {issues.map((issue) => (
          <p key={issue} className="mt-1 text-xs text-dim">
            {issue}
          </p>
        ))}
      </div>

      {blocking.length > 0 && (
        <div className="rounded-lg border border-error/40 bg-error-wash px-3.5 py-2.5">
          {blocking.map((b) => (
            <p key={b} className="text-xs text-cream">
              {b}
            </p>
          ))}
        </div>
      )}

      {/*
        * PHONE: each draft row as a stacked form block.
        *
        * This is an EDITABLE grid - five inputs per row at 46rem wide. Typing
        * into a field you can only half see, while the row scrolls under your
        * thumb, is the worst version of the sideways-table problem in the app.
        */}
      <div className="max-h-[26rem] space-y-3 overflow-auto rounded-lg border border-line p-3 md:hidden">
        {rows.map((row, i) => {
          const badPrice = !PRICE.test(row.price);
          return (
            <div
              key={`m-${row.category}-${row.name}-${i}`}
              className="space-y-2.5 rounded-lg border border-line-soft bg-bg p-3"
            >
              <div className="space-y-1">
                <label className="text-[0.65rem] font-semibold tracking-wider text-gold/70 uppercase">
                  Service
                </label>
                <Input
                  value={row.name}
                  onChange={(e) => onEdit(i, { name: e.target.value })}
                />
                {row.warning && (
                  <p className="text-xs text-error">{row.warning}</p>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-[0.65rem] font-semibold tracking-wider text-gold/70 uppercase">
                  Category
                </label>
                <Input
                  value={row.category}
                  onChange={(e) => onEdit(i, { category: e.target.value })}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[0.65rem] font-semibold tracking-wider text-gold/70 uppercase">
                    Price
                  </label>
                  <Input
                    className={`tabular ${badPrice ? "border-error/60" : ""}`}
                    value={row.price}
                    placeholder="0.00"
                    onChange={(e) => onEdit(i, { price: e.target.value.trim() })}
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[0.65rem] font-semibold tracking-wider text-gold/70 uppercase">
                    For
                  </label>
                  <select
                    className="w-full rounded-lg border border-line bg-bg px-2 py-2 text-sm text-cream outline-none focus:border-gold/60"
                    value={row.gender}
                    onChange={(e) =>
                      onEdit(i, {
                        gender: e.target.value as DraftService["gender"],
                      })
                    }
                  >
                    <option value="unisex">Everyone</option>
                    <option value="male">Men</option>
                    <option value="female">Women</option>
                  </select>
                </div>
              </div>

              {/* "From" in the table header. Spelled out here, where there is
                  room for the label the column abbreviates. */}
              <label className="flex items-center gap-2 text-sm text-dim">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-gold"
                  checked={row.isPriceVariable}
                  onChange={(e) =>
                    onEdit(i, { isPriceVariable: e.target.checked })
                  }
                />
                Price is a starting point
              </label>
            </div>
          );
        })}
      </div>

      <div className="hidden max-h-[26rem] overflow-auto rounded-lg border border-line md:block">
        <table className="w-full min-w-[46rem] text-sm">
          <thead className="sticky top-0 bg-card">
            <tr className="text-left text-xs uppercase tracking-wide text-dim">
              <th className="px-3 py-2 font-semibold">Category</th>
              <th className="px-3 py-2 font-semibold">Service</th>
              <th className="px-3 py-2 font-semibold">Price</th>
              <th className="px-3 py-2 font-semibold">For</th>
              <th className="px-3 py-2 font-semibold">From</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const badPrice = !PRICE.test(row.price);
              return (
                <tr
                  key={`${row.category}-${row.name}-${i}`}
                  className="border-t border-line align-top"
                >
                  <td className="px-2 py-1.5">
                    <Input
                      value={row.category}
                      onChange={(e) => onEdit(i, { category: e.target.value })}
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <Input
                      value={row.name}
                      onChange={(e) => onEdit(i, { name: e.target.value })}
                    />
                    {row.warning && (
                      <p className="mt-1 text-xs text-error">{row.warning}</p>
                    )}
                  </td>
                  <td className="px-2 py-1.5">
                    <Input
                      className={`tabular ${badPrice ? "border-error/60" : ""}`}
                      value={row.price}
                      placeholder="0.00"
                      onChange={(e) =>
                        onEdit(i, { price: e.target.value.trim() })
                      }
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <select
                      className="w-full rounded-lg border border-line bg-bg px-2 py-2 text-sm text-cream outline-none focus:border-gold/60"
                      value={row.gender}
                      onChange={(e) =>
                        onEdit(i, {
                          gender: e.target.value as DraftService["gender"],
                        })
                      }
                    >
                      <option value="unisex">Everyone</option>
                      <option value="male">Men</option>
                      <option value="female">Women</option>
                    </select>
                  </td>
                  <td className="px-2 py-1.5 text-center">
                    <input
                      type="checkbox"
                      className="mt-2.5 h-4 w-4 accent-gold"
                      checked={row.isPriceVariable}
                      onChange={(e) =>
                        onEdit(i, { isPriceVariable: e.target.checked })
                      }
                      aria-label="Price is a starting point"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ErrorNote error={error} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" onClick={onStartOver}>
          Start over
        </Button>
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={blocking.length > 0 || isPending}
            onClick={() =>
              onConfirm(
                /* Built explicitly rather than spread: `warning` is a review
                   screen concern and has no business being sent. */
                rows.map((row) => ({
                  category: row.category.trim(),
                  name: row.name.trim(),
                  price: row.price,
                  gender: row.gender,
                  isPriceVariable: row.isPriceVariable,
                })),
              )
            }
          >
            {isPending
              ? "Importing…"
              : `Confirm ${rows.length} service${rows.length === 1 ? "" : "s"}`}
          </Button>
        </div>
      </div>
    </div>
  );
}
