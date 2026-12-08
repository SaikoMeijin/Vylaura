"use client";

import { useState } from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import { formatMoney } from "@/lib/format";
import { useMe } from "@/hooks/use-me";
import { useBranchScope } from "@/lib/branch-scope";
import { downloadReport, useRevenueReport } from "@/hooks/use-reports";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { MonthPicker } from "@/components/ui/month-picker";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { RevenueTrend } from "@/components/dashboard/revenue-trend";
import { InsightList } from "@/components/reports/insight-list";
import { WeekdayPattern } from "@/components/reports/weekday-pattern";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorNote, ErrorState } from "@/components/ui/states";
import { istNow, monthLabel } from "@/lib/month";
import type { ReportKind } from "@/types/reports";

type ReportCard = {
  kind: ReportKind;
  title: string;
  blurb: string;
  /** Spans the whole chain, so an Owner has nothing to compare. */
  superOwnerOnly?: boolean;
  /** Leads the list and is styled as the one to read first. */
  lead?: boolean;
};

const REPORTS: ReportCard[] = [
  {
    kind: "executive",
    title: "Executive summary",
    blurb:
      "The whole month in one document: what drove the numbers, what is going wrong, and what to do about it. Synthesises the nine reports below.",
    lead: true,
  },
  {
    kind: "revenue",
    title: "Revenue",
    blurb: "Totals, discounts given, and the cash / UPI / card split.",
  },
  {
    kind: "services",
    title: "Service performance",
    blurb:
      "Best sellers, what never sold, and which services are busy enough to carry a higher price.",
  },
  {
    kind: "staff",
    title: "Staff performance",
    blurb:
      "Revenue, clients, commission payable and how much retail each person sells.",
  },
  {
    kind: "customers",
    title: "Customer analytics",
    blurb:
      "Repeat rate, first-time against returning spend, membership take-up and the win-back list.",
  },
  {
    kind: "inventory",
    title: "Inventory",
    blurb:
      "What sold, what to reorder, and how much cash is sitting on the shelf not moving.",
  },
  {
    kind: "memberships",
    title: "Memberships",
    blurb:
      "Sales and renewals by tier, how much of each plan members actually use, and who lapses this month. Fee income is kept apart from the service value honoured.",
  },
  {
    kind: "experience",
    title: "Customer experience",
    blurb:
      "Ratings and review volume, where they are moving, and which branch needs attention.",
  },
  {
    kind: "branches",
    title: "Branch comparison",
    blurb: "Every branch side by side, by revenue share and against its own goal.",
    superOwnerOnly: true,
  },
  {
    kind: "franchise",
    title: "Franchise comparison",
    blurb:
      "The deep branch-by-branch view: growth, customer mix, repeat rate, memberships, staffing, stock and ratings, ranked with the best and worst named.",
    superOwnerOnly: true,
  },
];

export default function ReportsPage() {
  const { data: me } = useMe();
  const { branchId } = useBranchScope();
  const [period, setPeriod] = useState(istNow);
  const [downloadError, setDownloadError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const revenue = useRevenueReport(period.year, period.month);

  /* Anything spanning branches is Super Owner only - the routes enforce it
     with requireSuperOwner, and offering the download to anyone else would
     just hand them a 403. */
  const reports = REPORTS.filter(
    (r) => !r.superOwnerOnly || me?.role === "super_owner",
  );

  async function download(kind: ReportKind, format: "xlsx" | "pdf") {
    setBusy(`${kind}-${format}`);
    setDownloadError(null);
    try {
      await downloadReport(kind, format, period, branchId ?? undefined);
    } catch (err) {
      setDownloadError(err);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="px-5 py-6 md:px-8">
      <PageHeader
        title="Reports"
        subtitle="Monthly performance, exportable for the accountant"
        action={
          <MonthPicker period={period} onChange={setPeriod} />
        }
      />

      {revenue.isLoading ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      ) : revenue.error ? (
        <Card>
          <ErrorState error={revenue.error} onRetry={() => revenue.refetch()} />
        </Card>
      ) : revenue.data ? (
        <>
          <InsightList insights={revenue.data.insights} />

          <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label="Revenue"
              value={formatMoney(revenue.data.summary.revenue)}
              hint={changeHint(
                revenue.data.comparison.revenueChange,
                revenue.data.comparison.label,
                `${revenue.data.summary.bills} bills`,
              )}
              accent
            />
            <KpiCard
              label="Average bill"
              value={formatMoney(revenue.data.summary.avgBillValue)}
              hint={changeHint(
                revenue.data.comparison.avgBillChange,
                revenue.data.comparison.label,
              )}
            />
            <KpiCard
              label="Discounts given"
              value={formatMoney(revenue.data.summary.discounts)}
              hint={`${revenue.data.summary.discountRate}% of menu price`}
            />
            <KpiCard
              label="Cash / UPI / Card"
              value={[
                revenue.data.summary.cash,
                revenue.data.summary.upi,
                revenue.data.summary.card,
              ]
                .map(formatMoney)
                .join(" · ")}
            />
          </div>

          <div className="mb-5 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
            <Card className="overflow-hidden">
              <CardHeader title={`Daily revenue · ${revenue.data.label}`} />
              <RevenueTrend
                points={revenue.data.daily.map((d) => ({
                  date: d.date,
                  amount: d.revenue,
                }))}
              />
            </Card>

            <Card className="p-5">
              <h2 className="text-[0.95rem] font-semibold text-cream">
                Where it came from
              </h2>
              <dl className="mt-4 space-y-3 text-sm">
                <SplitRow
                  label="Services"
                  value={revenue.data.summary.serviceRevenue}
                  total={revenue.data.summary.revenue}
                />
                <SplitRow
                  label="Products"
                  value={revenue.data.summary.productRevenue}
                  total={revenue.data.summary.revenue}
                />
                {/* Plan fees are their own line. They bought no stylist time,
                    so folding them into services would flatter that figure
                    with money that never touched a chair. */}
                <SplitRow
                  label="Membership fees"
                  value={revenue.data.summary.membershipRevenue}
                  total={revenue.data.summary.revenue}
                />
              </dl>

              {Number(revenue.data.summary.benefitsGiven) > 0 && (
                <p className="mt-4 text-xs leading-relaxed text-dim">
                  A further{" "}
                  <span className="tabular text-gold">
                    {formatMoney(revenue.data.summary.benefitsGiven)}
                  </span>{" "}
                  of service value was honoured against membership benefits on{" "}
                  {revenue.data.summary.billsWithBenefit} bill
                  {revenue.data.summary.billsWithBenefit === 1 ? "" : "s"}. That
                  is not a discount and not revenue lost: the customer paid for
                  it when they bought the plan.
                </p>
              )}

              {revenue.data.bestDay && (
                <p className="mt-5 border-t border-line-soft pt-3 text-xs text-dim">
                  Best day was {revenue.data.bestDay.date} at{" "}
                  <span className="tabular text-cream">
                    {formatMoney(revenue.data.bestDay.revenue)}
                  </span>
                  .
                </p>
              )}
            </Card>
          </div>

          {/* Which day is quiet is the most directly actionable thing on this
              page: it is where an off-peak rule belongs. */}
          <Card className="mb-5 overflow-hidden">
            <CardHeader title="By day of the week" />
            <WeekdayPattern
              rows={revenue.data.byWeekday}
              quietestDay={revenue.data.quietestDay}
            />
          </Card>
        </>
      ) : null}

      <h2 className="mt-8 mb-3 text-[0.95rem] font-semibold text-cream">
        Download for {monthLabel(period)}
      </h2>

      {downloadError ? (
        <div className="mb-3">
          <ErrorNote error={downloadError} />
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {reports.map((r) => (
          <Card
            key={r.kind}
            className={
              r.lead
                ? "flex flex-col border-gold/45 bg-gold-wash p-5 sm:col-span-2 xl:col-span-3"
                : "flex flex-col p-5"
            }
          >
            <h3 className="text-sm font-semibold text-cream">
              {r.title}
              {r.lead && (
                <span className="ml-2 text-[0.65rem] font-medium tracking-wider text-gold uppercase">
                  Start here
                </span>
              )}
            </h3>
            <p className="mt-1 flex-1 text-xs leading-relaxed text-dim">
              {r.blurb}
            </p>

            <div className="mt-4 flex gap-2">
              <Button
                size="sm"
                className="flex-1"
                disabled={busy === `${r.kind}-xlsx`}
                onClick={() => download(r.kind, "xlsx")}
              >
                <FileSpreadsheet className="h-4 w-4" />
                {busy === `${r.kind}-xlsx` ? "…" : "Excel"}
              </Button>
              <Button
                size="sm"
                className="flex-1"
                disabled={busy === `${r.kind}-pdf`}
                onClick={() => download(r.kind, "pdf")}
              >
                <FileText className="h-4 w-4" />
                {busy === `${r.kind}-pdf` ? "…" : "PDF"}
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

/**
 * "+12.4% vs August 2026", or just the fallback when there is no prior month.
 *
 * A bare figure has no scale. The comparison is what turns "Rs 3,40,000" into
 * something an owner can react to.
 */
function changeHint(
  change: string | null,
  previousLabel: string,
  fallback?: string,
): string | undefined {
  if (change === null) return fallback;
  const sign = Number(change) >= 0 ? "+" : "";
  const movement = `${sign}${change}% vs ${previousLabel}`;
  return fallback ? `${fallback} · ${movement}` : movement;
}

function SplitRow({
  label,
  value,
  total,
}: {
  label: string;
  value: string;
  total: string;
}) {
  const percent =
    Number(total) === 0 ? 0 : Math.round((Number(value) / Number(total)) * 100);

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <dt className="text-dim">{label}</dt>
        <dd className="tabular font-medium text-cream">{formatMoney(value)}</dd>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line-soft">
        <div
          className="h-full rounded-full bg-gold/70"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
