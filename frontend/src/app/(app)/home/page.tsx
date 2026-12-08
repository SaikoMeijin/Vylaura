"use client";

import Link from "next/link";
import { Receipt, Users } from "lucide-react";
import { formatMoney, formatTime } from "@/lib/format";
import { useMe } from "@/hooks/use-me";
import { useReceptionistDashboard } from "@/hooks/use-dashboard";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { SkeletonRows } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import {
  RecordCard,
  RecordCardHeader,
  RecordCardList,
  RecordFields,
} from "@/components/ui/record-card";

const TODAY = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

export default function HomePage() {
  const { data: me } = useMe();
  const dashboard = useReceptionistDashboard();

  const bills = dashboard.data?.recentBills ?? [];

  return (
    <div className="px-5 py-6 md:px-8">
      <PageHeader
        title={me ? `Welcome, ${me.name.split(" ")[0]}` : "Welcome"}
        subtitle={TODAY.format(new Date())}
      />

      {/* The two things a receptionist actually reaches for, sized for a
          tablet at the counter. */}
      <div className="mb-6 flex flex-wrap gap-3">
        <Link
          href="/billing"
          className="inline-flex h-14 flex-1 items-center justify-center gap-2.5 rounded-lg bg-gold px-6 text-base font-semibold text-[#1a1a1a] transition-colors hover:bg-[#e0bd4a] sm:flex-none sm:px-10"
        >
          <Receipt className="h-5 w-5" />
          Quick Bill
        </Link>
        <Link
          href="/customers"
          className="inline-flex h-14 flex-1 items-center justify-center gap-2.5 rounded-lg border border-gold/40 px-6 text-base font-medium text-cream transition-colors hover:border-gold hover:bg-card-hover sm:flex-none sm:px-10"
        >
          <Users className="h-5 w-5" />
          Customers
        </Link>
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <KpiCard
          label="Revenue today"
          value={formatMoney(dashboard.data?.today.revenue ?? "0.00")}
          accent
        />
        <KpiCard
          label="Bills today"
          value={String(dashboard.data?.today.bills ?? 0)}
        />
        <KpiCard
          label="Average bill"
          value={formatMoney(dashboard.data?.today.avgBillValue ?? "0.00")}
        />
      </div>

      {/*
       * "Today's bills", not an appointment list. This product is walk-in only -
       * there is no booking anywhere in it, so there are no Confirmed /
       * Waiting / In Progress states to show, whatever the mockup implied.
       */}
      <Card className="overflow-hidden">
        <CardHeader title="Today's bills" />

        {dashboard.isLoading ? (
          <SkeletonRows rows={6} />
        ) : dashboard.error ? (
          <ErrorState
            error={dashboard.error}
            onRetry={() => dashboard.refetch()}
          />
        ) : bills.length === 0 ? (
          <EmptyState
            title="No bills yet today"
            hint="Ring up the first walk-in and it will appear here."
            action={
              <Link
                href="/billing"
                className="inline-flex h-9 items-center rounded-lg bg-gold px-3 text-sm font-medium text-[#1a1a1a] hover:bg-[#e0bd4a]"
              >
                Start a bill
              </Link>
            }
          />
        ) : (
          <>
          {/*
            * PHONE: one card per bill.
            *
            * Time and amount are what the receptionist scans for, so they take
            * the top line; the service and staff lists sit underneath where
            * they can wrap instead of truncating.
            */}
          <div className="p-3 md:hidden">
            <RecordCardList>
              {bills.map((bill) => (
                <RecordCard key={bill.id}>
                  <RecordCardHeader
                    title={bill.customerName}
                    subtitle={
                      <span className="font-mono">{bill.invoiceNumber}</span>
                    }
                    trailing={
                      <>
                        <div className="tabular text-base font-semibold text-cream">
                          {formatMoney(bill.totalAmount)}
                        </div>
                        <div className="tabular text-xs text-dim">
                          {formatTime(bill.createdAt)}
                        </div>
                      </>
                    }
                  />

                  <RecordFields
                    columns={2}
                    items={[
                      {
                        /* Joined server-side since G2 - this used to need one
                           request per row on the first screen of the day. */
                        label: "Service",
                        value: (
                          <span className="whitespace-normal">
                            {bill.services.length > 0
                              ? bill.services.join(", ")
                              : "-"}
                          </span>
                        ),
                      },
                      {
                        label: "Staff",
                        value: (
                          <span className="whitespace-normal">
                            {bill.staffNames.length > 0
                              ? bill.staffNames.join(", ")
                              : "-"}
                          </span>
                        ),
                      },
                      {
                        label: "Payment",
                        value: (
                          <span className="capitalize">
                            {bill.paymentMethod}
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
            <table className="w-full min-w-[46rem] text-sm">
              <thead>
                <tr className="border-b border-line text-left">
                  <Th>Time</Th>
                  <Th>Customer</Th>
                  <Th>Service</Th>
                  <Th>Staff</Th>
                  <Th>Payment</Th>
                  <Th align="right">Amount</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {bills.map((bill) => (
                  <tr key={bill.id} className="hover:bg-card-hover">
                    <td className="tabular py-3 pr-3 pl-4 text-dim">
                      {formatTime(bill.createdAt)}
                    </td>
                    <td className="py-3 pr-3">
                      <span className="block text-cream">
                        {bill.customerName}
                      </span>
                      <span className="block font-mono text-[0.7rem] text-dim">
                        {bill.invoiceNumber}
                      </span>
                    </td>
                    {/* Joined server-side since G2 - this used to need one
                        request per row on the first screen of the day. */}
                    <td className="py-3 pr-3 text-dim">
                      {bill.services.length > 0 ? bill.services.join(", ") : "-"}
                    </td>
                    <td className="py-3 pr-3 text-dim">
                      {bill.staffNames.length > 0
                        ? bill.staffNames.join(", ")
                        : "-"}
                    </td>
                    <td className="py-3 pr-3 text-dim capitalize">
                      {bill.paymentMethod}
                    </td>
                    <td className="tabular py-3 pr-4 text-right font-medium text-cream">
                      {formatMoney(bill.totalAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Card>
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
