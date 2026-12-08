"use client";

import { useMemo, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { formatMoney, formatPhone } from "@/lib/format";
import { can, useMe } from "@/hooks/use-me";
import {
  useDeleteStaff,
  useSaveStaff,
  useStaffRoster,
} from "@/hooks/use-staff";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { MonthPicker } from "@/components/ui/month-picker";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { SkeletonRows } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import {
  RecordCard,
  RecordCardActions,
  RecordCardHeader,
  RecordCardList,
  RecordFields,
} from "@/components/ui/record-card";
import { StaffDialog } from "@/components/staff/staff-dialog";
import { StaffServicesDialog } from "@/components/staff/staff-services-dialog";
import { istNow, monthLabel } from "@/lib/month";
import type { Staff } from "@/types/staff";

export default function StaffPage() {
  const { data: me } = useMe();
  const canManage = can(me, "staff.manage");

  const [showInactive, setShowInactive] = useState(false);
  const [period, setPeriod] = useState(istNow);
  const [editing, setEditing] = useState<Staff | null>(null);
  const [creating, setCreating] = useState(false);
  /* Whose service breakdown is open. Separate from `editing` - looking at what
     somebody has done is not the same action as changing their record, and
     sharing one piece of state would put an owner one stray click from a
     commission rate they only meant to read. */
  const [viewing, setViewing] = useState<Staff | null>(null);

  const roster = useStaffRoster(showInactive, period.year, period.month);
  const saveStaff = useSaveStaff();
  const deleteStaff = useDeleteStaff();

  /* Stable identity, so the payout totals below are not recomputed every
     render. */
  const rows = useMemo(() => roster.data ?? [], [roster.data]);

  /*
   * What the owner owes this month, and what the team brought in.
   *
   * Money stays a string end to end, so this sums in PAISE and formats back -
   * the same trick the backend uses, and the reason a float never touches a
   * figure someone gets paid.
   */
  const totals = useMemo(() => {
    const paise = (v: string) => Math.round(Number(v) * 100);
    const revenue = rows.reduce((n, r) => n + paise(r.totalRevenue), 0);
    const commission = rows.reduce((n, r) => n + paise(r.commissionEarned), 0);
    // Summed apart from commission and never added to it: this is money the
    // customer already handed over, not money the owner still owes.
    const tips = rows.reduce((n, r) => n + paise(r.tipsEarned), 0);
    return {
      revenue: (revenue / 100).toFixed(2),
      commission: (commission / 100).toFixed(2),
      tips: (tips / 100).toFixed(2),
      clients: rows.reduce((n, r) => n + r.clientsServed, 0),
    };
  }, [rows]);

  function close() {
    setCreating(false);
    setEditing(null);
    saveStaff.reset();
  }

  return (
    <div className="px-5 py-6 md:px-8">
      <PageHeader
        title="Staff"
        subtitle="Who works here, what they brought in, and what they are owed. Tap a name for their full service history"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <MonthPicker period={period} onChange={setPeriod} />
            {canManage && (
              <Button variant="primary" onClick={() => setCreating(true)}>
                <Plus className="h-4 w-4" />
                Add staff
              </Button>
            )}
          </div>
        }
      />

      {/* The payout summary an owner settles up from at month end. Two across
          on a phone, so all four are visible without scrolling past them. */}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Commission payable"
          value={formatMoney(totals.commission)}
          hint={`${monthLabel(period)} · across everyone below`}
          accent
        />
        <KpiCard
          label="Revenue generated"
          value={formatMoney(totals.revenue)}
          hint="Services plus product sales"
        />
        <KpiCard label="Clients served" value={String(totals.clients)} />
        {/* Deliberately NOT in "Commission payable" above: the customer has
            already handed this over, so it is not money the owner owes. */}
        <KpiCard
          label="Tips received"
          value={formatMoney(totals.tips)}
          hint="Paid by customers, not by the salon"
        />
      </div>

      <label className="mb-4 inline-flex items-center gap-2 text-sm text-dim">
        <input
          type="checkbox"
          checked={showInactive}
          onChange={(e) => setShowInactive(e.target.checked)}
          className="h-4 w-4 accent-[#d4af37]"
        />
        Show inactive staff
      </label>

      <Card className="overflow-hidden">
        {roster.isLoading ? (
          <SkeletonRows rows={6} />
        ) : roster.error ? (
          <ErrorState error={roster.error} onRetry={() => roster.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No staff yet"
            hint="Add the people who perform services so bills can credit them."
            action={
              canManage ? (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => setCreating(true)}
                >
                  Add the first staff member
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
          {/*
            * PHONE: one card per staff member.
            *
            * This is the widest table in the app at 64rem - ten columns, six
            * of them figures. Sideways on a phone it is unreadable, and this
            * is the screen an owner opens at month end to settle payouts, so
            * the commission figure has to be legible at a glance. It leads
            * the card in gold, exactly as it leads the column in the table.
            */}
          <div className="p-3 md:hidden">
            <RecordCardList>
              {rows.map((s) => (
                <RecordCard
                  key={s.id}
                  className={s.isActive ? undefined : "opacity-55"}
                >
                  <RecordCardHeader
                    title={s.name}
                    subtitle={formatPhone(s.phone)}
                    trailing={
                      <>
                        <div className="tabular text-base font-semibold text-gold">
                          {formatMoney(s.commissionEarned)}
                        </div>
                        <div className="text-[0.65rem] tracking-wider text-gold/70 uppercase">
                          Commission
                        </div>
                      </>
                    }
                  />

                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {s.isActive ? (
                      <Badge className="border-success/35 bg-success-wash text-success">
                        Active
                      </Badge>
                    ) : (
                      <Badge className="border-line bg-card-hover text-dim">
                        Inactive
                      </Badge>
                    )}
                    {/* Not a problem to fix - most barbers never sign in, so
                        its absence is not worth a row of its own here. */}
                    {s.hasLogin && (
                      <Badge className="border-line bg-card-hover text-dim">
                        Has login
                      </Badge>
                    )}
                  </div>

                  <RecordFields
                    columns={3}
                    items={[
                      { label: "Revenue", value: formatMoney(s.totalRevenue) },
                      { label: "Clients", value: s.clientsServed },
                      /* The RATE, not an amount. Labelled apart from the
                         commission figure above so a payout is never read off
                         the wrong one. */
                      { label: "Rate", value: `${s.commissionRate}%` },
                      {
                        /* Tips are NOT owed by the salon - the customer
                           already paid them. */
                        label: "Tips received",
                        value:
                          Number(s.tipsEarned) > 0
                            ? formatMoney(s.tipsEarned)
                            : "-",
                      },
                    ]}
                  />

                  <RecordCardActions>
                    {/* What this person has actually done - every service,
                        how many times, what it earned. */}
                    <Button size="sm" onClick={() => setViewing(s)}>
                      Services
                    </Button>

                    {canManage && (
                      <>
                        <Button size="sm" onClick={() => setEditing(s)}>
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={deleteStaff.isPending}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Remove ${s.name}? Their past invoices and commission are kept.`,
                              )
                            ) {
                              deleteStaff.mutate(s.id);
                            }
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </Button>
                      </>
                    )}
                  </RecordCardActions>
                </RecordCard>
              ))}
            </RecordCardList>

            {/* The table's tfoot. It is the figure the owner came for, so it
                is restated rather than dropped with the columns. */}
            {rows.length > 1 && (
              <div className="mt-3 rounded-xl border border-line bg-card-hover px-4 py-3">
                <p className="text-sm font-semibold text-cream">
                  Total · everyone above
                </p>
                <RecordFields
                  columns={2}
                  items={[
                    { label: "Revenue", value: formatMoney(totals.revenue) },
                    { label: "Clients", value: totals.clients },
                    {
                      label: "Commission",
                      value: (
                        <span className="font-semibold text-gold">
                          {formatMoney(totals.commission)}
                        </span>
                      ),
                    },
                    { label: "Tips", value: formatMoney(totals.tips) },
                  ]}
                />
              </div>
            )}
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[64rem] text-sm">
              <thead>
                <tr className="border-b border-line text-left">
                  <Th>Name</Th>
                  <Th>Phone</Th>
                  {/* The RATE, not an amount - the two commission columns are
                      deliberately named apart so a payout is never read off
                      the wrong one. */}
                  <Th align="right">Rate</Th>
                  <Th align="right">Revenue</Th>
                  <Th align="right">Clients</Th>
                  <Th align="right">Commission earned</Th>
                  {/* Tips are NOT owed by the salon - the customer already
                      paid them. Kept in its own column so it can never be
                      read as part of the payout. */}
                  <Th align="right">Tips received</Th>
                  <Th>Login</Th>
                  <Th>Status</Th>
                  {canManage && <th className="w-20" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {rows.map((s) => (
                  <tr
                    key={s.id}
                    className={s.isActive ? "hover:bg-card-hover" : "opacity-55"}
                  >
                    <td className="py-3 pr-3 pl-4 font-medium">
                      {/*
                        * The name opens what this person has actually done -
                        * every service, how many times, what it earned. The
                        * row already carries one month's totals; the breakdown
                        * behind it is the question those totals raise.
                        */}
                      <button
                        type="button"
                        onClick={() => setViewing(s)}
                        className="text-left text-cream underline-offset-4 hover:text-gold hover:underline"
                      >
                        {s.name}
                      </button>
                    </td>
                    <td className="tabular py-3 pr-3 text-dim">
                      {formatPhone(s.phone)}
                    </td>
                    <td className="tabular py-3 pr-3 text-right text-dim">
                      {s.commissionRate}%
                    </td>
                    <td className="tabular py-3 pr-3 text-right text-cream">
                      {formatMoney(s.totalRevenue)}
                    </td>
                    <td className="tabular py-3 pr-3 text-right text-dim">
                      {s.clientsServed}
                    </td>
                    <td className="tabular py-3 pr-3 text-right font-medium text-gold">
                      {formatMoney(s.commissionEarned)}
                    </td>
                    <td className="tabular py-3 pr-3 text-right text-dim">
                      {Number(s.tipsEarned) > 0 ? formatMoney(s.tipsEarned) : "-"}
                    </td>
                    <td className="py-3 pr-3">
                      {s.hasLogin ? (
                        <Badge className="border-line bg-card-hover text-dim">
                          Has login
                        </Badge>
                      ) : (
                        /* Not a problem to fix - most barbers never sign in. */
                        <span className="text-xs text-dim">-</span>
                      )}
                    </td>
                    <td className="py-3 pr-3">
                      {s.isActive ? (
                        <Badge className="border-success/35 bg-success-wash text-success">
                          Active
                        </Badge>
                      ) : (
                        <Badge className="border-line bg-card-hover text-dim">
                          Inactive
                        </Badge>
                      )}
                    </td>
                    {canManage && (
                      <td className="py-3 pr-4">
                        <div className="flex justify-end gap-0.5">
                          <button
                            type="button"
                            aria-label={`Edit ${s.name}`}
                            onClick={() => setEditing(s)}
                            className="rounded p-1.5 text-dim hover:bg-card-hover hover:text-gold"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${s.name}`}
                            disabled={deleteStaff.isPending}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Remove ${s.name}? Their past invoices and commission are kept.`,
                                )
                              ) {
                                deleteStaff.mutate(s.id);
                              }
                            }}
                            className="rounded p-1.5 text-dim hover:bg-error-wash hover:text-error"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>

              {rows.length > 1 && (
                <tfoot>
                  <tr className="border-t border-line">
                    <td className="py-3 pr-3 pl-4 font-semibold text-cream">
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
                    <td className="tabular py-3 pr-3 text-right font-semibold text-gold">
                      {formatMoney(totals.commission)}
                    </td>
                    <td className="tabular py-3 pr-3 text-right text-dim">
                      {formatMoney(totals.tips)}
                    </td>
                    <td />
                    <td />
                    {canManage && <td />}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          </>
        )}

      </Card>

      {viewing && (
        <StaffServicesDialog
          staff={viewing}
          period={period}
          onClose={() => setViewing(null)}
        />
      )}

      {(creating || editing) && (
        <StaffDialog
          staff={editing ?? undefined}
          isPending={saveStaff.isPending}
          error={saveStaff.error}
          onClose={close}
          onSave={(input) =>
            saveStaff.mutate({ id: editing?.id, input }, { onSuccess: close })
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
      className={`py-2.5 pr-3 text-xs font-medium tracking-wider text-gold/75 uppercase first:pl-4 ${
        align === "right" ? "text-right" : "text-left"
      }`}
    >
      {children}
    </th>
  );
}
