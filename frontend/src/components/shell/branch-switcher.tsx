"use client";

import { Building2 } from "lucide-react";
import { useBranchScope } from "@/lib/branch-scope";

/**
 * Only a Super Owner sees this. Everyone else is pinned to one branch by their
 * token, so a picker would be a control that cannot change anything.
 */
export function BranchSwitcher() {
  const { branchId, setBranchId, branches, isSuperOwner } = useBranchScope();

  if (!isSuperOwner || branches.length === 0) return null;

  return (
    <div className="px-3 pb-3">
      <label
        htmlFor="branch-switcher"
        className="mb-1.5 flex items-center gap-1.5 px-2 text-[0.65rem] font-semibold tracking-wider text-gold/75 uppercase"
      >
        <Building2 className="h-3 w-3" aria-hidden="true" />
        Working branch
      </label>

      <select
        id="branch-switcher"
        value={branchId ?? ""}
        onChange={(e) => setBranchId(e.target.value)}
        className="w-full rounded-lg border border-line bg-bg px-3 py-2.5 text-sm text-cream focus:border-gold/60 focus:outline-none focus-visible:outline-2 focus-visible:outline-gold"
      >
        {branches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.code} · {b.name}
          </option>
        ))}
      </select>

      <p className="mt-1.5 px-2 text-[0.7rem] leading-snug text-dim">
        Billing, stock and the dashboard all follow this branch.
      </p>
    </div>
  );
}
