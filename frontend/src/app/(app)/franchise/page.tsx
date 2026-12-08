"use client";

import { formatMoney, formatMoneyWhole } from "@/lib/format";
import { daysLeftInMonth } from "@/lib/month";
import { useSuperOwnerDashboard } from "@/hooks/use-dashboard";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { GoalBar } from "@/components/dashboard/goal-bar";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { RevenueTrend } from "@/components/dashboard/revenue-trend";
import { TopServices } from "@/components/dashboard/top-services";

export default function FranchisePage() {
  const dashboard = useSuperOwnerDashboard();

  if (dashboard.isLoading) {
    return (
      <div className="space-y-4 px-5 py-6 md:px-8">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-72 w-full" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
      </div>
    );
  }

  if (dashboard.error || !dashboard.data) {
    return (
      <div className="px-5 py-6 md:px-8">
        <PageHeader title="Franchise Overview" />
        <Card>
          <ErrorState
            error={dashboard.error}
            onRetry={() => dashboard.refetch()}
          />
        </Card>
      </div>
    );
  }

  const { branches, kpis, topBranch, revenueTrend, topServices } =
    dashboard.data;

  /* Every branch target added up. The server sends them per branch, and the
     franchise figure is only meaningful against their sum. */
  const combinedTarget = branches.reduce((n, b) => n + Number(b.goal.target), 0);
  const combinedPercent =
    combinedTarget === 0
      ? 0
      : Math.round((Number(kpis.franchiseRevenue) / combinedTarget) * 1000) / 10;
  const daysLeft = daysLeftInMonth();

  return (
    <div className="px-5 py-6 md:px-8">
      <PageHeader
        title="Franchise Overview"
        subtitle="Every branch this month, the one needing attention first"
      />

      {/*
        * PROGRESS, NOT AN ALARM.
        *
        * This was a red "under 30% of target" warning. On the 1st of a month
        * every branch is at zero, so it fired before anybody had rung up a
        * single bill - technically true, and useless. What an owner opening
        * this page wants is how far along the month is.
        */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-lg border border-line bg-card px-4 py-3 text-sm">
        <span>
          <span className="tabular font-semibold text-gold">
            {formatMoneyWhole(kpis.franchiseRevenue)}
          </span>
          <span className="text-dim">
            {" "}
            of {formatMoneyWhole(String(combinedTarget))} this month
          </span>
        </span>
        <span className="tabular text-xs text-dim">
          {combinedPercent}% of target · {daysLeft} day
          {daysLeft === 1 ? "" : "s"} left
        </span>
      </div>

      <Card className="mb-5 overflow-hidden">
        <CardHeader title="Monthly revenue goals" />
        {branches.length === 0 ? (
          <EmptyState
            title="No branches yet"
            hint="Add a branch to start tracking goals."
          />
        ) : (
          /*
           * The server returns these sorted LOWEST PERCENT FIRST so the branch
           * in trouble sits at the top. Rendering in the order received is the
           * whole point - never re-sort by name or revenue here.
           */
          <ul className="divide-y divide-line-soft">
            {branches.map((b) => (
              <li key={b.branchId} className="px-5 py-4">
                <GoalBar goal={b.goal} label={`${b.code} · ${b.name}`} />
                <p className="tabular mt-1 text-xs text-dim">
                  {b.bills} bill{b.bills === 1 ? "" : "s"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Franchise revenue"
          value={formatMoneyWhole(kpis.franchiseRevenue)}
          hint="This month"
          accent
        />
        <KpiCard label="Branches" value={String(kpis.totalBranches)} />
        <KpiCard
          label="Customers"
          value={String(kpis.totalCustomers)}
          hint={`${kpis.newCustomersThisMonth} new this month`}
        />
        <KpiCard
          label="Average bill"
          value={formatMoney(kpis.avgBillValue)}
          hint={`${kpis.totalStaff} staff`}
        />
      </div>

      {topBranch && (
        <Card className="mb-5 px-5 py-4">
          <p className="text-xs tracking-wider text-gold/75 uppercase">
            Top performing branch
          </p>
          <p className="mt-1 text-xl font-semibold text-cream">
            {topBranch.code}
            <span className="ml-2 text-sm font-normal text-dim">
              {topBranch.name}
            </span>
          </p>
          <p className="tabular text-sm text-gold">
            {topBranch.percent}% of target
          </p>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Card className="overflow-hidden">
          <CardHeader title="Franchise revenue trend" />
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
