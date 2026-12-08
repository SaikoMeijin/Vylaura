"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import {
  Ban,
  ChevronDown,
  ChevronRight,
  Download,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { downloadFile } from "@/lib/api/client";
import { formatDateTime, formatMoney, formatPhone } from "@/lib/format";
import { can, useMe } from "@/hooks/use-me";
import { useDebounced } from "@/hooks/use-debounced";
import { useActiveStaff } from "@/hooks/use-catalog";
import {
  useInvoices,
  useVoidInvoice,
  type InvoiceFilters,
} from "@/hooks/use-invoices";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/field";
import { InvoiceStatusBadge } from "@/components/ui/badge";
import { Pagination } from "@/components/ui/pagination";
import { SkeletonRows } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import {
  RecordCard,
  RecordCardActions,
  RecordCardHeader,
  RecordCardList,
  RecordFields,
} from "@/components/ui/record-card";
import { InvoiceDetailRow } from "@/components/invoices/invoice-detail-row";
import { VoidDialog } from "@/components/invoices/void-dialog";
import type { InvoiceListItem } from "@/types/billing";

const PAGE_SIZE = 25;

/** Today in SALON time, which is the only day the register means by "today". */
function todayInSalon(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export default function InvoicesPage() {
  const { data: me } = useMe();

  /*
   * Whether the secondary filters are showing. PHONE ONLY.
   *
   * The filter block is six controls. Laid out down a 390px screen that is
   * most of the viewport before a single invoice appears, so on a phone only
   * the search box stays out and the rest sit behind a toggle. At md the
   * `md:grid` and `md:flex` halves of these classes win and the whole block
   * is always visible, exactly as before - this flag has no effect there.
   */
  const [filtersOpen, setFiltersOpen] = useState(false);

  /*
   * THE REGISTER OPENS ON TODAY.
   *
   * It used to open on every bill the branch had ever raised, which after a
   * few months is thousands of rows and never the one being looked for. Today
   * is what somebody at the counter wants - "did that bill go through" - and
   * the date fields and the search are right there to widen it.
   *
   * Searching CLEARS the dates. Typing an invoice number and getting nothing
   * because the bill was from last week is the exact frustration this
   * otherwise introduces.
   */
  const [filters, setFilters] = useState<InvoiceFilters>(() => ({
    page: 1,
    pageSize: PAGE_SIZE,
    from: todayInSalon(),
    to: todayInSalon(),
  }));
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounced(search, 300);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [voiding, setVoiding] = useState<InvoiceListItem | null>(null);

  const staff = useActiveStaff();

  /*
   * A SEARCH LOOKS ACROSS ALL TIME, not just the day on screen.
   *
   * Somebody typing an invoice number or a phone is looking for one specific
   * bill and has no idea which day it was on. Leaving today's dates applied
   * would answer "no such bill" for a bill that plainly exists.
   */
  const term = debouncedSearch.trim();
  const invoices = useInvoices({
    ...filters,
    ...(term ? { from: undefined, to: undefined } : {}),
    search: term || undefined,
  });
  const voidInvoice = useVoidInvoice();

  /* Any filter change resets to page 1 - otherwise a narrower filter can leave
     the user on a page that no longer exists, showing an empty table. */
  const patch = (changes: Partial<InvoiceFilters>) =>
    setFilters((prev) => ({ ...prev, ...changes, page: 1 }));

  const rows = invoices.data?.data ?? [];
  const meta = invoices.data?.meta;

  /*
   * How many secondary filters are set, for the badge on the phone's Filters
   * button. The dates are counted only when a search is NOT running, because
   * a search ignores them - badging a filter that is not being applied is
   * worse than showing no badge at all.
   */
  const activeFilterCount =
    (filters.staffId ? 1 : 0) +
    (filters.paymentMethod ? 1 : 0) +
    (filters.status ? 1 : 0) +
    (!term && filters.from ? 1 : 0) +
    (!term && filters.to ? 1 : 0);

  /*
   * Staff have no business in the bill register, so the nav does not offer it.
   * This catches someone typing the URL - it is a courtesy, not a guard. The
   * server refusing the request is the real enforcement.
   */
  if (me?.role === "staff") {
    return (
      <div className="px-5 py-6 md:px-8">
        <PageHeader title="Invoices" />
        <Card>
          <EmptyState
            title="Invoices are not part of your account"
            hint="Head to Billing to ring up a sale, or My Performance to see your own numbers."
            action={
              <Link
                href="/billing"
                className="inline-flex h-9 items-center rounded-lg bg-gold px-3 text-sm font-medium text-[#1a1a1a] hover:bg-[#e0bd4a]"
              >
                Go to billing
              </Link>
            }
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="px-5 py-6 md:px-8">
      <PageHeader title="Invoices" subtitle="Every bill, including voided ones" />

      <Card className="mb-5 space-y-3 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="relative min-w-[16rem] flex-1">
            <label htmlFor="inv-search" className="sr-only">
              Search invoices
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dim"
              aria-hidden="true"
            />
            <Input
              id="inv-search"
              type="search"
              placeholder="Invoice number, customer name or phone"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setFilters((prev) => ({ ...prev, page: 1 }));
              }}
              className="pl-9"
            />
          </div>

          <div
            className={cn(
              "min-w-[12rem] space-y-1.5 md:block",
              !filtersOpen && "hidden",
            )}
          >
            <Label htmlFor="staff">Worked on by</Label>
            <Select
              id="staff"
              value={filters.staffId ?? ""}
              onChange={(e) => patch({ staffId: e.target.value || undefined })}
            >
              {/* Matches bills this person PERFORMED a line on, which is not
                  the same as the bills they rang up. */}
              <option value="">Anyone</option>
              {(staff.data ?? []).map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div
          className={cn(
            "gap-3 sm:grid-cols-2 md:grid lg:grid-cols-4",
            filtersOpen ? "grid" : "hidden",
          )}
        >
          <div className="space-y-1.5">
            <Label htmlFor="from">From</Label>
            <Input
              id="from"
              type="date"
              value={filters.from ?? ""}
              onChange={(e) => patch({ from: e.target.value || undefined })}
              disabled={Boolean(term)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="to">To</Label>
            <Input
              id="to"
              type="date"
              value={filters.to ?? ""}
              onChange={(e) => patch({ to: e.target.value || undefined })}
              disabled={Boolean(term)}
            />
            {/* Said out loud, because the fields still show today's date while
                a search deliberately ignores them. Silently overridden inputs
                are how somebody concludes the filter is broken. */}
            {term && (
              <p className="text-xs text-gold">Searching all dates</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="payment">Payment</Label>
            <Select
              id="payment"
              value={filters.paymentMethod ?? ""}
              onChange={(e) =>
                patch({
                  paymentMethod:
                    (e.target.value as InvoiceFilters["paymentMethod"]) ||
                    undefined,
                })
              }
            >
              <option value="">Any</option>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="card">Card</option>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="status">Status</Label>
            <Select
              id="status"
              value={filters.status ?? ""}
              onChange={(e) =>
                patch({
                  status:
                    (e.target.value as InvoiceFilters["status"]) || undefined,
                })
              }
            >
              <option value="">Any</option>
              <option value="completed">Completed</option>
              <option value="voided">Voided</option>
            </Select>
          </div>
        </div>

        {/* Phone only. The count is what stops the collapsed state from
            hiding a filter somebody forgot they set - "no invoices match"
            with no visible reason is the failure this avoids. */}
        <button
          type="button"
          onClick={() => setFiltersOpen((open) => !open)}
          aria-expanded={filtersOpen}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-line px-3 py-2.5 text-sm text-dim md:hidden"
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          {filtersOpen ? "Hide filters" : "Filters"}
          {!filtersOpen && activeFilterCount > 0 && (
            <span className="tabular rounded-full bg-gold-wash px-1.5 py-0.5 text-xs font-medium text-gold">
              {activeFilterCount}
            </span>
          )}
        </button>
      </Card>

      <Card className="overflow-hidden">
        {invoices.isLoading ? (
          <SkeletonRows rows={8} />
        ) : invoices.error ? (
          <ErrorState
            error={invoices.error}
            onRetry={() => invoices.refetch()}
          />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No invoices match these filters"
            hint="Try widening the date range, or clear the filters to see everything."
            action={
              <Button
                size="sm"
                onClick={() => {
                  setSearch("");
                  setFilters({ page: 1, pageSize: PAGE_SIZE });
                }}
              >
                Clear filters
              </Button>
            }
          />
        ) : (
          <>
            {/*
              * PHONE: one card per bill.
              *
              * The table below is 46rem wide. On a 390px screen that is four
              * screenfuls sideways per row, so checking whether this
              * morning's bill went through means scrolling right to find the
              * total and left again to read the name. The card carries the
              * same eight columns stacked, and tapping it expands the lines
              * exactly as the chevron does on desktop.
              */}
            <div className="p-3 md:hidden">
              <RecordCardList>
                {rows.map((row) => {
                  const isOpen = expanded === row.id;

                  return (
                    <RecordCard
                      key={row.id}
                      className={row.status === "voided" ? "opacity-60" : undefined}
                    >
                      <RecordCardHeader
                        title={
                          row.customerName ?? (
                            <span className="text-dim">Walk-in</span>
                          )
                        }
                        subtitle={
                          row.customerName
                            ? formatPhone(row.customerPhone)
                            : undefined
                        }
                        trailing={
                          <>
                            <div className="tabular text-base font-semibold text-cream">
                              {formatMoney(row.totalAmount)}
                            </div>
                            <div className="mt-1">
                              <InvoiceStatusBadge status={row.status} />
                            </div>
                          </>
                        }
                      />

                      <RecordFields
                        columns={2}
                        items={[
                          {
                            label: "Invoice",
                            value: (
                              <span className="font-mono text-xs">
                                {row.invoiceNumber}
                              </span>
                            ),
                          },
                          {
                            label: "Payment",
                            value: (
                              <span className="capitalize">
                                {row.paymentMethod}
                                {/* The bill took money more than one way.
                                    Spelled out here rather than left in a
                                    title attribute - a phone has no hover,
                                    so a tooltip is invisible. */}
                                {row.paymentSplit && (
                                  <span className="ml-1.5 text-[0.7rem] text-gold">
                                    Split
                                  </span>
                                )}
                              </span>
                            ),
                          },
                          {
                            label: "Date",
                            value: (
                              <span className="whitespace-normal">
                                {formatDateTime(row.createdAt)}
                                {row.enteredAt && (
                                  <span className="mt-0.5 block text-[0.7rem] text-gold">
                                    Entered later
                                  </span>
                                )}
                              </span>
                            ),
                          },
                        ]}
                      />

                      {row.paymentSplit && (
                        <p className="tabular mt-2 text-xs text-dim">
                          {(["cash", "upi", "card"] as const)
                            .filter((m) => Number(row.paymentSplit![m]) > 0)
                            .map(
                              (m) =>
                                `${m.toUpperCase()} ${formatMoney(row.paymentSplit![m])}`,
                            )
                            .join(" + ")}
                        </p>
                      )}

                      <RecordCardActions>
                        <Button
                          size="sm"
                          onClick={() => setExpanded(isOpen ? null : row.id)}
                          aria-expanded={isOpen}
                        >
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                          {isOpen ? "Hide lines" : "Lines"}
                        </Button>

                        <Button
                          size="sm"
                          onClick={() =>
                            downloadFile(
                              `/billing/invoices/${row.id}/pdf`,
                              `${row.invoiceNumber}.pdf`,
                            )
                          }
                        >
                          <Download className="h-4 w-4" />
                          PDF
                        </Button>

                        {/* Owner+ only. A voided bill cannot be voided again -
                            the server returns 422. */}
                        {can(me, "billing.void") &&
                          row.status === "completed" && (
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={() => setVoiding(row)}
                            >
                              <Ban className="h-4 w-4" />
                              Void
                            </Button>
                          )}
                      </RecordCardActions>

                      {isOpen && (
                        <div className="mt-3 border-t border-line-soft">
                          <InvoiceDetailRow invoiceId={row.id} />
                        </div>
                      )}
                    </RecordCard>
                  );
                })}
              </RecordCardList>
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[46rem] text-sm">
                <thead>
                  <tr className="border-b border-line text-left">
                    <th className="w-9" />
                    <Th>Invoice</Th>
                    <Th>Customer</Th>
                    <Th>Date</Th>
                    <Th>Payment</Th>
                    <Th>Status</Th>
                    <Th align="right">Total</Th>
                    <th className="w-24" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {rows.map((row) => {
                    const isOpen = expanded === row.id;

                    return (
                      <Fragment key={row.id}>
                        <tr
                          className={
                            row.status === "voided"
                              ? "opacity-60"
                              : "hover:bg-card-hover"
                          }
                        >
                          <td className="pl-3">
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              aria-label={`${isOpen ? "Hide" : "Show"} lines for ${row.invoiceNumber}`}
                              onClick={() => setExpanded(isOpen ? null : row.id)}
                              className="rounded p-1.5 text-dim hover:text-cream"
                            >
                              {isOpen ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </button>
                          </td>

                          <td className="py-3 pr-3 font-mono text-xs text-cream">
                            {row.invoiceNumber}
                          </td>

                          <td className="py-3 pr-3">
                            {row.customerName ? (
                              <>
                                <span className="block text-cream">
                                  {row.customerName}
                                </span>
                                <span className="tabular block text-xs text-dim">
                                  {formatPhone(row.customerPhone)}
                                </span>
                              </>
                            ) : (
                              <span className="text-dim">Walk-in</span>
                            )}
                          </td>

                          <td className="py-3 pr-3 text-dim">
                            {formatDateTime(row.createdAt)}
                            {/*
                              * A bill entered after the fact is dated when the
                              * visit happened, so nothing in this column would
                              * otherwise say it was keyed in later - which is
                              * the first thing asked when a day's cash does
                              * not reconcile.
                              */}
                            {row.enteredAt && (
                              <span
                                className="mt-0.5 block text-[0.7rem] text-gold"
                                title={`Entered later, on ${formatDateTime(row.enteredAt)}`}
                              >
                                Entered later
                              </span>
                            )}
                          </td>

                          <td className="py-3 pr-3 text-dim">
                            <span className="capitalize">
                              {row.paymentMethod}
                            </span>
                            {/* The bill took money more than one way. The
                                header column shows the largest share, so
                                without this the rest is invisible. */}
                            {row.paymentSplit && (
                              <span
                                className="mt-0.5 block text-[0.7rem] text-gold"
                                title={(["cash", "upi", "card"] as const)
                                  .filter(
                                    (m) => Number(row.paymentSplit![m]) > 0,
                                  )
                                  .map(
                                    (m) =>
                                      `${m.toUpperCase()} ${formatMoney(row.paymentSplit![m])}`,
                                  )
                                  .join(" + ")}
                              >
                                Split
                              </span>
                            )}
                          </td>

                          <td className="py-3 pr-3">
                            <InvoiceStatusBadge status={row.status} />
                          </td>

                          <td className="tabular py-3 pr-3 text-right font-medium text-cream">
                            {formatMoney(row.totalAmount)}
                          </td>

                          <td className="py-3 pr-3">
                            <div className="flex justify-end gap-1">
                              <button
                                type="button"
                                aria-label={`Download ${row.invoiceNumber}`}
                                onClick={() =>
                                  downloadFile(
                                    `/billing/invoices/${row.id}/pdf`,
                                    `${row.invoiceNumber}.pdf`,
                                  )
                                }
                                className="rounded p-2 text-dim hover:bg-card-hover hover:text-gold"
                              >
                                <Download className="h-4 w-4" />
                              </button>

                              {/* Owner+ only. A voided bill cannot be voided
                                  again - the server returns 422. */}
                              {can(me, "billing.void") &&
                                row.status === "completed" && (
                                  <button
                                    type="button"
                                    aria-label={`Void ${row.invoiceNumber}`}
                                    onClick={() => setVoiding(row)}
                                    className="rounded p-2 text-dim hover:bg-error-wash hover:text-error"
                                  >
                                    <Ban className="h-4 w-4" />
                                  </button>
                                )}
                            </div>
                          </td>
                        </tr>

                        {isOpen && (
                          <tr>
                            <td colSpan={8} className="p-0">
                              <InvoiceDetailRow invoiceId={row.id} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {meta && (
              <div className="border-t border-line-soft">
                <Pagination
                  page={meta.page}
                  pageSize={meta.pageSize}
                  total={meta.total}
                  onPageChange={(page) =>
                    setFilters((prev) => ({ ...prev, page }))
                  }
                />
              </div>
            )}
          </>
        )}
      </Card>

      {voiding && (
        <VoidDialog
          invoiceNumber={voiding.invoiceNumber}
          isPending={voidInvoice.isPending}
          error={voidInvoice.error}
          onCancel={() => {
            setVoiding(null);
            voidInvoice.reset();
          }}
          onConfirm={(reason) =>
            voidInvoice.mutate(
              { id: voiding.id, reason },
              { onSuccess: () => setVoiding(null) },
            )
          }
        />
      )}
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
      className={`py-2.5 pr-3 text-xs font-medium tracking-wider text-gold/75 uppercase ${
        align === "right" ? "text-right" : "text-left"
      }`}
    >
      {children}
    </th>
  );
}
