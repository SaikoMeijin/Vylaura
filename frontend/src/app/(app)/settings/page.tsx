"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { PageHeader } from "@/components/shell/page-header";
import { TeamTab } from "@/components/settings/team-tab";
import { BranchTab } from "@/components/settings/branch-tab";
import { BranchAdmin } from "@/components/settings/branch-admin";
import { DiscountsTab } from "@/components/settings/discounts-tab";

type Tab = "team" | "branch" | "discounts";

const TABS: { id: Tab; label: string }[] = [
  { id: "team", label: "Team & access" },
  { id: "branch", label: "Branch" },
  { id: "discounts", label: "Discounts" },
];

export default function SettingsPage() {
  const [tab, setTab] = useState<Tab>("team");

  return (
    <div className="px-5 py-6 md:px-8">
      <PageHeader
        title="Settings"
        subtitle="Who can get in, and how this branch runs"
      />

      <div className="mb-5 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "rounded-lg px-4 py-2 text-sm font-medium transition-colors",
              tab === t.id
                ? "bg-gold-wash text-gold"
                : "text-dim hover:bg-card-hover hover:text-cream",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "team" && <TeamTab />}
      {tab === "branch" && (
        <div className="space-y-5">
          {/* Super Owner only; renders nothing for an Owner, who has one
              branch and no business opening another. */}
          <BranchAdmin />
          <BranchTab />
        </div>
      )}
      {tab === "discounts" && <DiscountsTab />}
    </div>
  );
}
