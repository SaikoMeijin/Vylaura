"use client";

import { useState } from "react";
import { formatMoney, formatMoneyWhole } from "@/lib/format";
import { useOwnerDashboard } from "@/hooks/use-dashboard";
import { useBranchScope } from "@/lib/branch-scope";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { GoalBar } from "@/components/dashboard/goal-bar";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { RevenueTrend } from "@/components/dashboard/revenue-trend";
import { TopServices } from "@/components/dashboard/top-services";
import { FootfallCard } from "@/components/dashboard/footfall-card";

const MONTH = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  month: "long",
  year: "numeric",
});

export default function DashboardPage() {
  const dashboard = useOwnerDashboard();
  const { isSuperOwner, branchId } = useBranchScope();
  /* Week first: it is the comparison an owner actually makes day to day. */
  const [footfallPeriod, setFootfallPeriod] = useState<"week" | "month">("week");

  if (isSuperOwner && !branchId) {
    return (
      <div className="px-5 py-6 md:px-8">
        <PageHeader title="Dashboard" />
        <Card>
          <EmptyState
            title="Choose a working branch"
            hint="This dashboard covers one branch. Pick one in the sidebar, or open Franchise Overview to see them all."
          />
        </Card>
      </div>
    );
  }

  if (dashboard.isLoading) {
    return (
      <div className="space-y-4 px-5 py-6 md:px-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-32 w-full" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (dashboard.error || !dashboard.data) {
    return (
      <div className="px-5 py-6 md:px-8">
        <PageHeader title="Dashboard" />
        <Card>
          <ErrorState
            error={dashboard.error}
            onRetry={() => dashboard.refetch()}
          />
        </Card>
      </div>
    );
  }

  const { branch, goal, kpis, revenueTrend, topServices } = dashboard.data;

  return (
    <div className="px-5 py-6 md:px-8">
      <PageHeader
        title="Dashboard"
        subtitle={`${branch.name} · ${branch.code}`}
      />

      <Card className="mb-5 p-6">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-[0.95rem] font-semibold text-cream">
            Monthly revenue goal · {MONTH.format(new Date())}
          </h2>
          <p className="tabular text-2xl font-bold text-gold">
            {formatMoneyWhole(goal.current)}
            <span className="ml-2 text-sm font-normal text-dim">
              of {formatMoneyWhole(goal.target)}
            </span>
          </p>
        </div>
        <GoalBar goal={goal} />
      </Card>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Revenue today"
          value={formatMoney(kpis.revenueToday)}
          hint={`${kpis.billsToday} bill${kpis.billsToday === 1 ? "" : "s"}`}
          accent
        />
        <KpiCard
          label="Average bill"
          value={formatMoney(kpis.avgBillValue)}
          hint={`${kpis.billsThisMonth} this month`}
        />
        <KpiCard
          label="New customers"
          value={String(kpis.newCustomersThisMonth)}
          hint="This month"
        />
        <KpiCard label="Active staff" value={String(kpis.activeStaff)} />
      </div>

      {/* Footfall sits ABOVE revenue on purpose: how many people came is the
          question an owner asks first, and it is the one that explains the
          revenue underneath it. */}
      <div className="mb-4">
        <FootfallCard
          period={footfallPeriod}
          onPeriodChange={setFootfallPeriod}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Card className="overflow-hidden">
          <CardHeader title="Revenue this month" />
          <RevenueTrend points={revenueTrend} />
        </Card>

        <Card className="overflow-hidden">
          <CardHeader title="Top services" />
          <TopServices services={topServices} />
        </Card>
      </div>
    </div>
  );
}
