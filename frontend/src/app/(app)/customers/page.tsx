"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatDate, formatMoney, formatPhone } from "@/lib/format";
import { useDebounced } from "@/hooks/use-debounced";
import {
  useCustomerStats,
  useCustomers,
  type CustomerFilters,
} from "@/hooks/use-customers";
import { PageHeader } from "@/components/shell/page-header";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { CustomerStanding } from "@/components/ui/badge";
import { GenderIcon } from "@/components/ui/gender-icon";
import { Pagination } from "@/components/ui/pagination";
import { SkeletonRows } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import {
  RecordCard,
  RecordCardHeader,
  RecordCardList,
  RecordFields,
} from "@/components/ui/record-card";
import type { CustomerCategory } from "@/types/customer";

const PAGE_SIZE = 25;

type QuickFilter = {
  id: string;
  label: string;
  filters: Partial<CustomerFilters>;
};

/**
 * Membership standing leads, because it is what the salon acts on.
 *
 * "Members" is who can be offered a benefit at the counter today. "Past
 * members" is the renewal list - somebody who paid once and let it lapse is a
 * far warmer prospect than someone who never joined, and they are invisible
 * unless you can filter for them.
 *
 * Category and isActive remain separate fields underneath and still drive
 * segmentation, reports and campaigns; they simply are not the first question
 * an owner asks of this screen any more.
 */
const QUICK_FILTERS: QuickFilter[] = [
  { id: "all", label: "All", filters: {} },
  { id: "members", label: "Members", filters: { membership: "member" } },
  { id: "past-members", label: "Past members", filters: { membership: "past_member" } },
  { id: "regular", label: "Regular", filters: { category: "regular" } },
  { id: "new", label: "New", filters: { category: "new" } },
  { id: "inactive", label: "Inactive", filters: { isActive: false } },
];

export default function CustomersPage() {
  const router = useRouter();
  const [active, setActive] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const debouncedSearch = useDebounced(search, 300);
  const quick = QUICK_FILTERS.find((f) => f.id === active) ?? QUICK_FILTERS[0]!;

  const customers = useCustomers({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch.trim() || undefined,
    category: quick.filters.category as CustomerCategory | undefined,
    isActive: quick.filters.isActive,
    membership: quick.filters.membership,
  });

  const stats = useCustomerStats();

  const rows = customers.data?.data ?? [];
  const meta = customers.data?.meta;

  return (
    <div className="px-5 py-6 md:px-8">
      <PageHeader title="Customers" subtitle="Everyone who has visited" />

      {/* Two across on a phone. One column stacked four deep pushed the
          search box and the whole list below the fold. */}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total" value={stats.data?.total} />
        <StatCard label="Members" value={stats.data?.members} accent />
        {/* The renewal list, and the reason past membership is tracked at all. */}
        <StatCard label="Past members" value={stats.data?.pastMembers} />
        {/* `newThisMonth` counts customers ACQUIRED this month, which is a
            different question from the `new` category (first visit, not yet
            regular). Both are real; this card asks the first one. */}
        <StatCard label="New this month" value={stats.data?.newThisMonth} />
      </div>

      <Card className="mb-5 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[16rem] flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dim"
              aria-hidden="true"
            />
            <Input
              type="search"
              placeholder="Search by name or phone"
              aria-label="Search customers"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="pl-9"
            />
          </div>

          {/*
            * Six segment chips. Wrapped, they become three rows of buttons
            * above the list on a phone; as a single scrolling strip they cost
            * one row and read like the segmented control they are.
            *
            * `-mx-4 px-4` lets the strip bleed to the card's edges so the last
            * chip is visibly cut off, which is what tells somebody there is
            * more to swipe to. Reverts to the wrapping row at md.
            */}
          <div className="-mx-4 flex w-full gap-1.5 overflow-x-auto px-4 pb-0.5 md:mx-0 md:w-auto md:flex-wrap md:overflow-visible md:px-0">
            {QUICK_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={active === f.id}
                onClick={() => {
                  setActive(f.id);
                  setPage(1);
                }}
                className={cn(
                  "shrink-0 rounded-lg border px-3 py-2 text-sm whitespace-nowrap transition-colors",
                  active === f.id
                    ? "border-gold/45 bg-gold-wash text-gold"
                    : "border-line text-dim hover:border-gold/40 hover:text-cream",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {customers.isLoading ? (
          <SkeletonRows rows={8} />
        ) : customers.error ? (
          <ErrorState
            error={customers.error}
            onRetry={() => customers.refetch()}
          />
        ) : rows.length === 0 ? (
          <EmptyState
            title={
              debouncedSearch
                ? "No customers match that search"
                : "No customers in this segment yet"
            }
            hint="New customers are added from the billing screen, as part of the bill."
            action={
              <Link
                href="/billing"
                className="inline-flex h-9 items-center rounded-lg bg-gold px-3 text-sm font-medium text-[#1a1a1a] hover:bg-[#e0bd4a]"
              >
                Go to billing
              </Link>
            }
          />
        ) : (
          <>
            {/*
              * PHONE: one card per customer, the whole card tappable.
              *
              * On desktop the name is a link; a 40px-wide link is not a target
              * on a phone, so the card itself navigates and the name is just
              * text. Spend leads because that is what an owner scans this list
              * for.
              */}
            <div className="p-3 md:hidden">
              <RecordCardList>
                {rows.map((c) => (
                  <RecordCard
                    key={c.id}
                    label={`Open ${c.name}`}
                    onClick={() => router.push(`/customers/${c.id}`)}
                  >
                    <RecordCardHeader
                      title={
                        <span className="flex items-center gap-2">
                          <GenderIcon gender={c.gender} />
                          <span className="truncate">{c.name}</span>
                        </span>
                      }
                      subtitle={formatPhone(c.phone)}
                      trailing={
                        <div className="tabular text-base font-semibold text-cream">
                          {formatMoney(c.totalSpent)}
                        </div>
                      }
                    />

                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <CustomerStanding
                        membershipTier={c.membershipTier}
                        category={c.category}
                        isActive={c.isActive}
                      />
                      {/* Lapsed members are the renewal conversation, so
                          they stay marked even once the tier is gone. */}
                      {!c.membershipTier && c.isPastMember && (
                        <span className="text-xs text-muted">Past member</span>
                      )}
                    </div>

                    <RecordFields
                      columns={3}
                      items={[
                        { label: "Visits", value: c.totalVisits },
                        {
                          /* Never folded into Total spent - a tip is the
                             stylist's, not the salon's takings. */
                          label: "Tips",
                          value:
                            Number(c.tipsGiven) > 0
                              ? formatMoney(c.tipsGiven)
                              : "-",
                        },
                        { label: "Last visit", value: formatDate(c.lastVisitAt) },
                      ]}
                    />
                  </RecordCard>
                ))}
              </RecordCardList>
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[50rem] text-sm">
                <thead>
                  <tr className="border-b border-line text-left">
                    <th className="w-12" />
                    <Th>Name</Th>
                    <Th>Phone</Th>
                    <Th>Segment</Th>
                    <Th align="right">Visits</Th>
                    <Th align="right">Total spent</Th>
                    <Th align="right">Tips given</Th>
                    <Th>Last visit</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {rows.map((c) => (
                    <tr key={c.id} className="hover:bg-card-hover">
                      <td className="py-3 pl-4">
                        <GenderIcon gender={c.gender} />
                      </td>
                      <td className="py-3 pr-3">
                        <Link
                          href={`/customers/${c.id}`}
                          className="text-cream underline-offset-4 hover:text-gold hover:underline"
                        >
                          {c.name}
                        </Link>
                      </td>
                      <td className="tabular py-3 pr-3 text-dim">
                        {formatPhone(c.phone)}
                      </td>
                      <td className="py-3 pr-3">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <CustomerStanding
                            membershipTier={c.membershipTier}
                            category={c.category}
                            isActive={c.isActive}
                          />
                          {/* Lapsed members are the renewal conversation, so
                              they stay marked even once the tier is gone. */}
                          {!c.membershipTier && c.isPastMember && (
                            <span
                              title="Held a membership before"
                              className="text-xs text-muted"
                            >
                              Past member
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="tabular py-3 pr-3 text-right text-dim">
                        {c.totalVisits}
                      </td>
                      <td className="tabular py-3 pr-3 text-right font-medium text-cream">
                        {formatMoney(c.totalSpent)}
                      </td>
                      {/* Never folded into Total spent - a tip is the
                          stylist's, not the salon's takings. */}
                      <td className="tabular py-3 pr-3 text-right text-dim">
                        {Number(c.tipsGiven) > 0 ? formatMoney(c.tipsGiven) : "-"}
                      </td>
                      <td className="py-3 pr-4 text-dim">
                        {formatDate(c.lastVisitAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {meta && (
              <div className="border-t border-line-soft">
                <Pagination
                  page={meta.page}
                  pageSize={meta.pageSize}
                  total={meta.total}
                  onPageChange={setPage}
                />
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}

function StatCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: number | undefined;
  accent?: boolean;
}) {
  return (
    <Card className="px-5 py-4">
      <p className="text-xs tracking-wider text-gold/75 uppercase">{label}</p>
      <p
        className={cn(
          "tabular mt-1 text-2xl font-bold",
          accent ? "text-gold" : "text-cream",
        )}
      >
        {value ?? "-"}
      </p>
    </Card>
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
      className={`py-2.5 pr-3 text-xs font-medium tracking-wider text-gold/75 uppercase ${
        align === "right" ? "text-right" : "text-left"
      }`}
    >
      {children}
    </th>
  );
}
