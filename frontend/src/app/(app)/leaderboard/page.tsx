"use client";

import { useMemo, useState } from "react";
import { Crown, Medal } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format";
import { useMe } from "@/hooks/use-me";
import { useLeaderboard } from "@/hooks/use-staff";
import { PageHeader } from "@/components/shell/page-header";
import { Card } from "@/components/ui/card";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { MonthPicker } from "@/components/ui/month-picker";
import {
  RecordCard,
  RecordCardHeader,
  RecordCardList,
  RecordFields,
} from "@/components/ui/record-card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { istNow, monthLabel } from "@/lib/month";
import type { LeaderboardRow } from "@/types/staff";

export default function LeaderboardPage() {
  const { data: me } = useMe();
  const [period, setPeriod] = useState(istNow);

  const board = useLeaderboard(period.year, period.month);
  /* Stable identity, so the totals below are not recomputed every render. */
  const rows = useMemo(() => board.data ?? [], [board.data]);

  /* A Staff user gets only their own row back - the server filters it. The
     page has to read sensibly with one entry, not as a broken podium. */
  const isOwnRowOnly = me?.role === "staff";
  /* Everyone on the roster is listed now, including those who billed nothing.
     They belong in the table, but a podium celebrating a zero is nonsense -
     so the top three are drawn from people who actually sold something. */
  const podium = isOwnRowOnly
    ? []
    : rows.filter((r) => Number(r.totalRevenue) > 0).slice(0, 3);

  /*
   * Payout totals. Money stays a string end to end, so this sums in paise and
   * formats back - the same trick the backend uses, and the reason a float
   * never touches a figure someone gets paid.
   */
  const totals = useMemo(() => {
    const paise = (v: string) => Math.round(Number(v) * 100);
    const revenue = rows.reduce((n, r) => n + paise(r.totalRevenue), 0);
    const commission = rows.reduce((n, r) => n + paise(r.commissionEarned), 0);
    const clients = rows.reduce((n, r) => n + r.clientsServed, 0);
    return {
      revenue: (revenue / 100).toFixed(2),
      commission: (commission / 100).toFixed(2),
      clients,
    };
  }, [rows]);

  return (
    <div className="px-5 py-6 md:px-8">
      <PageHeader
        title={isOwnRowOnly ? "My Performance" : "Leaderboard"}
        subtitle="Ranked on service revenue plus product sales"
        action={
          <MonthPicker period={period} onChange={setPeriod} />
        }
      />

      {board.isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : board.error ? (
        <Card>
          <ErrorState error={board.error} onRetry={() => board.refetch()} />
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            title="No staff at this branch yet"
            hint="Add the people who perform services on the Staff page, and they will appear here as soon as bills name them."
          />
        </Card>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-3">
            <KpiCard
              label={isOwnRowOnly ? "My revenue" : "Total revenue"}
              value={formatMoney(totals.revenue)}
              hint={monthLabel(period)}
            />
            <KpiCard
              label={isOwnRowOnly ? "My commission" : "Commission payable"}
              value={formatMoney(totals.commission)}
              hint={
                isOwnRowOnly
                  ? "Earned this month"
                  : "Across everyone below"
              }
              accent
            />
            <KpiCard
              label="Clients served"
              value={String(totals.clients)}
            />
          </div>

          {podium.length > 0 && <Podium rows={podium} />}

          <Card className="overflow-hidden">
            {/*
              * PHONE: one card per person, rank in the corner.
              *
              * A staff member checks this on their own phone, so their own row
              * has to be findable without reading sideways. The gold wash that
              * marks it in the table is carried over to the card.
              */}
            <div className="p-3 md:hidden">
              <RecordCardList>
                {rows.map((row) => (
                  <RecordCard
                    key={row.staffId}
                    className={cn(
                      row.staffId === me?.staffId && "border-gold/45 bg-gold-wash/40",
                    )}
                  >
                    <RecordCardHeader
                      title={
                        <span className="flex items-center gap-2">
                          <span className="tabular shrink-0 text-dim">
                            #{row.rank}
                          </span>
                          <span className="truncate">{row.staffName}</span>
                          {row.staffId === me?.staffId && (
                            <span className="shrink-0 text-xs text-muted">
                              You
                            </span>
                          )}
                        </span>
                      }
                      trailing={
                        <>
                          <div className="tabular text-base font-semibold text-cream">
                            {formatMoney(row.totalRevenue)}
                          </div>
                          <div className="text-[0.65rem] tracking-wider text-gold/70 uppercase">
                            Total
                          </div>
                        </>
                      }
                    />

                    <RecordFields
                      columns={2}
                      items={[
                        {
                          label: "Service revenue",
                          value: formatMoney(row.serviceRevenue),
                        },
                        {
                          label: "Product sales",
                          value: formatMoney(row.productSales),
                        },
                        { label: "Clients", value: row.clientsServed },
                        {
                          label: "Commission",
                          value: (
                            <span className="text-gold">
                              {formatMoney(row.commissionEarned)}
                            </span>
                          ),
                        },
                      ]}
                    />
                  </RecordCard>
                ))}
              </RecordCardList>
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[44rem] text-sm">
                <thead>
                  <tr className="border-b border-line text-left">
                    <Th>Rank</Th>
                    <Th>Staff</Th>
                    <Th align="right">Service revenue</Th>
                    <Th align="right">Product sales</Th>
                    <Th align="right">Total</Th>
                    <Th align="right">Clients</Th>
                    <Th align="right">Commission</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {rows.map((row) => (
                    <tr
                      key={row.staffId}
                      className={cn(
                        "hover:bg-card-hover",
                        row.staffId === me?.staffId && "bg-gold-wash/40",
                      )}
                    >
                      <td className="tabular py-3 pr-3 pl-4 text-dim">
                        {row.rank}
                      </td>
                      <td className="py-3 pr-3 font-medium text-cream">
                        {row.staffName}
                        {row.staffId === me?.staffId && (
                          <span className="ml-2 text-xs text-muted">You</span>
                        )}
                      </td>
                      <td className="tabular py-3 pr-3 text-right text-dim">
                        {formatMoney(row.serviceRevenue)}
                      </td>
                      <td className="tabular py-3 pr-3 text-right text-dim">
                        {formatMoney(row.productSales)}
                      </td>
                      <td className="tabular py-3 pr-3 text-right font-semibold text-cream">
                        {formatMoney(row.totalRevenue)}
                      </td>
                      <td className="tabular py-3 pr-3 text-right text-dim">
                        {row.clientsServed}
                      </td>
                      <td className="tabular py-3 pr-4 text-right text-gold">
                        {formatMoney(row.commissionEarned)}
                      </td>
                    </tr>
                  ))}
                </tbody>

                {rows.length > 1 && (
                  <tfoot>
                    <tr className="border-t border-line">
                      <td />
                      <td className="py-3 pr-3 text-sm font-semibold text-cream">
                        Total
                      </td>
                      <td />
                      <td />
                      <td className="tabular py-3 pr-3 text-right font-semibold text-cream">
                        {formatMoney(totals.revenue)}
                      </td>
                      <td className="tabular py-3 pr-3 text-right text-dim">
                        {totals.clients}
                      </td>
                      <td className="tabular py-3 pr-4 text-right font-semibold text-gold">
                        {formatMoney(totals.commission)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

          </Card>
        </div>
      )}
    </div>
  );
}

/** Top three, with first place raised. Order on screen is 2nd, 1st, 3rd. */
function Podium({ rows }: { rows: LeaderboardRow[] }) {
  /*
   * DOM order is 1st, 2nd, 3rd. The raised-middle arrangement is done with
   * CSS `order` at sm and up, NOT by reordering the array.
   *
   * The array used to be [second, first, third], which is the right reading
   * order for three columns with the winner raised between them. Below sm the
   * grid collapses to ONE column, and that same array then reads top to
   * bottom as 2nd, 1st, 3rd - a podium where the runner-up is above the
   * winner. On a phone the only sensible order is the ranking itself.
   */
  const ordered = rows.slice(0, 3).filter(Boolean) as LeaderboardRow[];

  /* 2nd left, 1st centre, 3rd right - the classic podium, three columns up. */
  const COLUMN = { 1: "sm:order-2", 2: "sm:order-1", 3: "sm:order-3" } as const;

  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {ordered.map((row) => {
        const isFirst = row.rank === 1;
        return (
          <Card
            key={row.staffId}
            className={cn(
              "flex flex-col items-center px-5 py-6 text-center",
              COLUMN[row.rank as 1 | 2 | 3],
              isFirst
                ? "border-gold/45 bg-gold-wash sm:-mt-3 sm:pb-9"
                : "border-line",
            )}
          >
            {isFirst ? (
              <Crown className="h-7 w-7 text-gold" aria-hidden="true" />
            ) : (
              <Medal
                className={cn(
                  "h-6 w-6",
                  row.rank === 2 ? "text-[#c8cdd4]" : "text-[#c08457]",
                )}
                aria-hidden="true"
              />
            )}

            <p className="mt-2 text-xs font-semibold tracking-wider text-gold/75 uppercase">
              {row.rank === 1 ? "1st" : row.rank === 2 ? "2nd" : "3rd"}
            </p>

            <p
              className={cn(
                "mt-1 font-medium text-cream",
                isFirst ? "text-lg" : "text-base",
              )}
            >
              {row.staffName}
            </p>

            <p
              className={cn(
                "tabular mt-2 font-bold",
                isFirst ? "text-2xl text-gold" : "text-xl text-cream",
              )}
            >
              {formatMoney(row.totalRevenue)}
            </p>

            <p className="tabular mt-0.5 text-xs text-dim">
              {row.clientsServed} client{row.clientsServed === 1 ? "" : "s"}
            </p>
          </Card>
        );
      })}
    </div>
  );
}

function Th({
  children,
  align = "left",
}: {
  children: React.ReactNode;
  align?: "left" | "right";
}) {
  return (
    <th
      className={`py-2.5 pr-3 text-xs font-medium tracking-wider text-gold/75 uppercase first:pl-4 ${
        align === "right" ? "text-right" : "text-left"
      }`}
    >
      {children}
    </th>
  );
}
