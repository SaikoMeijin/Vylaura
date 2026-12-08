"use client";

import { use } from "react";
import Link from "next/link";
import { ArrowLeft, Download } from "lucide-react";
import { downloadFile } from "@/lib/api/client";
import { formatDate, formatMoney, formatPhone } from "@/lib/format";
import { useCustomer } from "@/hooks/use-customers";
import { Card } from "@/components/ui/card";
import { Badge, CustomerStanding } from "@/components/ui/badge";
import { TIER_LABEL, TIER_STYLE } from "@/types/membership";
import { GenderIcon } from "@/components/ui/gender-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { Button } from "@/components/ui/button";
import {
  RecordCard,
  RecordCardActions,
  RecordCardHeader,
  RecordCardList,
  RecordFields,
} from "@/components/ui/record-card";

export default function CustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const customer = useCustomer(id);

  if (customer.isLoading) {
    return (
      <div className="space-y-4 px-5 py-6 md:px-8">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (customer.error || !customer.data) {
    return (
      <div className="px-5 py-6 md:px-8">
        <BackLink />
        <Card className="mt-4">
          <ErrorState
            error={customer.error}
            onRetry={() => customer.refetch()}
          />
        </Card>
      </div>
    );
  }

  const c = customer.data;

  return (
    <div className="px-5 py-6 md:px-8">
      <BackLink />

      <Card className="mt-4 p-6">
        <div className="flex flex-wrap items-start gap-4">
          <GenderIcon gender={c.gender} className="h-12 w-12" />

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-display text-3xl font-semibold text-cream">
                {c.name}
              </h1>
              <CustomerStanding
                membershipTier={c.membershipTier}
                category={c.category}
                isActive={c.isActive}
              />
            </div>
            <p className="tabular mt-1 text-sm text-dim">
              {formatPhone(c.phone)}
            </p>

            {/* The renewal conversation, stated plainly rather than left for
                the owner to infer from a badge. */}
            {c.isPastMember && !c.membership && (
              <p className="mt-3 rounded-lg border border-warning/40 bg-warning-wash px-3 py-2 text-sm text-cream">
                Held a membership before and has not renewed. Worth offering
                one on their next visit.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-3">
            <Stat label="Visits" value={String(c.totalVisits)} />
            <Stat label="Total spent" value={formatMoney(c.totalSpent)} accent />
            <Stat label="Last visit" value={formatDate(c.lastVisitAt)} />
            {/* Kept OUT of "Total spent", which is what the salon took. A tip
                went to a stylist, so adding it there would overstate what this
                customer is worth to the business. */}
            {Number(c.tipsGiven) > 0 && (
              <Stat label="Tips given" value={formatMoney(c.tipsGiven)} />
            )}
          </div>
        </div>

        {c.membership && (
          <div className="mt-5 rounded-lg border border-gold/30 bg-gold-wash px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <Badge className={TIER_STYLE[c.membership.tier]}>
                {TIER_LABEL[c.membership.tier]}
              </Badge>
              <span className="text-dim capitalize">{c.membership.status}</span>
              <span className="text-dim">
                {formatDate(c.membership.startDate)} to{" "}
                {formatDate(c.membership.endDate)}
              </span>
            </div>

            {/* What is left of it. A membership is a set of benefits now, so
                the tier alone does not tell anyone what to offer. */}
            <p className="mt-2 text-xs text-cream">
              {[
                c.membership.haircutsRemaining > 0
                  ? `${c.membership.haircutsRemaining} free haircut${c.membership.haircutsRemaining === 1 ? "" : "s"}`
                  : null,
                c.membership.standardPicksRemaining > 0
                  ? `${c.membership.standardPicksRemaining} standard pick${c.membership.standardPicksRemaining === 1 ? "" : "s"}`
                  : null,
                c.membership.premiumPicksRemaining > 0
                  ? `${c.membership.premiumPicksRemaining} premium pick${c.membership.premiumPicksRemaining === 1 ? "" : "s"}`
                  : null,
                /* Only Royal carries the one-time bill benefit. */
                Number(c.membership.billDiscountAmount) > 0 &&
                !c.membership.billDiscountUsed
                  ? "bill benefit unused"
                  : null,
              ]
                .filter(Boolean)
                .join(" · ") || "All benefits used for this term"}
            </p>
          </div>
        )}
      </Card>

      <h2 className="mt-8 mb-3 text-[0.95rem] font-semibold text-cream">
        Visit history
      </h2>

      <Card className="overflow-hidden">
        {c.visits.length === 0 ? (
          <EmptyState
            title="No visits yet"
            hint="This customer was added but has not been billed."
          />
        ) : (
          <>
          {/* PHONE: one card per visit. */}
          <div className="p-3 md:hidden">
            <RecordCardList>
              {c.visits.map((visit) => (
                <RecordCard key={visit.invoiceId}>
                  <RecordCardHeader
                    title={formatDate(visit.date)}
                    subtitle={
                      <span className="font-mono">{visit.invoiceNumber}</span>
                    }
                    trailing={
                      <div className="tabular text-base font-semibold text-cream">
                        {formatMoney(visit.amount)}
                      </div>
                    }
                  />

                  <RecordFields
                    columns={2}
                    items={[
                      {
                        label: "Services",
                        value: (
                          <span className="whitespace-normal">
                            {visit.services.join(", ") || "-"}
                          </span>
                        ),
                      },
                      {
                        label: "Staff",
                        value: (
                          <span className="whitespace-normal">
                            {visit.staff.join(", ") || "-"}
                          </span>
                        ),
                      },
                    ]}
                  />

                  <RecordCardActions>
                    <Button
                      size="sm"
                      onClick={() =>
                        downloadFile(
                          `/billing/invoices/${visit.invoiceId}/pdf`,
                          `${visit.invoiceNumber}.pdf`,
                        )
                      }
                    >
                      <Download className="h-4 w-4" />
                      Download PDF
                    </Button>
                  </RecordCardActions>
                </RecordCard>
              ))}
            </RecordCardList>
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[44rem] text-sm">
              <thead>
                <tr className="border-b border-line text-left">
                  <Th>Date</Th>
                  <Th>Invoice</Th>
                  <Th>Services</Th>
                  <Th>Staff</Th>
                  <Th align="right">Amount</Th>
                  <th className="w-14" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {c.visits.map((visit) => (
                  <tr key={visit.invoiceId} className="hover:bg-card-hover">
                    <td className="py-3 pr-3 pl-4 text-dim">
                      {formatDate(visit.date)}
                    </td>
                    <td className="py-3 pr-3 font-mono text-xs text-cream">
                      {visit.invoiceNumber}
                    </td>
                    <td className="py-3 pr-3 text-cream">
                      {visit.services.join(", ") || "-"}
                    </td>
                    <td className="py-3 pr-3 text-dim">
                      {visit.staff.join(", ") || "-"}
                    </td>
                    <td className="tabular py-3 pr-3 text-right font-medium text-cream">
                      {formatMoney(visit.amount)}
                    </td>
                    <td className="py-3 pr-4">
                      <button
                        type="button"
                        aria-label={`Download ${visit.invoiceNumber}`}
                        onClick={() =>
                          downloadFile(
                            `/billing/invoices/${visit.invoiceId}/pdf`,
                            `${visit.invoiceNumber}.pdf`,
                          )
                        }
                        className="rounded p-2 text-dim hover:bg-card-hover hover:text-gold"
                      >
                        <Download className="h-4 w-4" />
                      </button>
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

function BackLink() {
  return (
    <Link
      href="/customers"
      className="inline-flex items-center gap-1.5 text-sm text-dim hover:text-gold"
    >
      <ArrowLeft className="h-4 w-4" />
      All customers
    </Link>
  );
}

function Stat({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div>
      <p className="text-xs tracking-wider text-gold/75 uppercase">{label}</p>
      <p
        className={`tabular mt-0.5 text-lg font-semibold ${
          accent ? "text-gold" : "text-cream"
        }`}
      >
        {value}
      </p>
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
