"use client";

import { useState } from "react";
import { formatDate, formatMoney } from "@/lib/format";
import { monthLabel, type Period } from "@/lib/month";
import { Input, Label } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { useStaffServices } from "@/hooks/use-staff";

/** Today in SALON time - the only "today" the register and this agree on. */
function todayInSalon(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
import { Modal } from "@/components/ui/modal";
import { SkeletonRows } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { cn } from "@/lib/cn";
import type { Staff } from "@/types/staff";

/**
 * What one person has actually done, service by service.
 *
 * ALL TIME IS THE DEFAULT. The roster row this opens from already answers the
 * monthly question - revenue, clients, commission for the month in the picker -
 * so opening on the same month would only repeat it. The question this panel
 * exists for is the one the roster cannot answer: what does this person
 * actually do, how often, and what is it worth.
 *
 * `revenue` here is a PERFORMANCE figure and matches the roster and the
 * leaderboard to the paisa - membership allowances counted at full price,
 * because the stylist did the same work whether the customer paid at the
 * counter or when they bought the plan. Reports keeps the net figure. Voided
 * bills are in neither.
 */
export function StaffServicesDialog({
  staff,
  period,
  onClose,
}: {
  staff: Staff;
  /** The month currently selected on the Staff page, for the narrower view. */
  period: Period;
  onClose: () => void;
}) {
  const [scope, setScope] = useState<"all" | "month" | "day">("all");
  /*
   * The day starts at today rather than empty, so choosing "A day" answers
   * something immediately instead of showing an empty panel and waiting for a
   * second interaction.
   */
  const [day, setDay] = useState(todayInSalon);

  const services = useStaffServices(
    staff.id,
    scope === "month" ? period : null,
    scope === "day" ? day : null,
  );

  const data = services.data;

  return (
    <Modal title={staff.name} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-dim">
            Every service performed, how many times, and what it earned.
          </p>

          <div
            role="radiogroup"
            aria-label="Period"
            className="inline-flex rounded-lg border border-line p-1"
          >
            {(
              [
                { value: "all", label: "All time" },
                { value: "month", label: monthLabel(period) },
                { value: "day", label: "A day" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={scope === opt.value}
                onClick={() => setScope(opt.value)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  scope === opt.value
                    ? "bg-gold text-[#1a1a1a]"
                    : "text-dim hover:text-cream",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Only when a day is being asked for. A date field permanently on
            screen invites somebody to set it and then wonder why the month
            switcher above stopped mattering. */}
        {scope === "day" && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="staff-day">Day</Label>
              <Input
                id="staff-day"
                type="date"
                value={day}
                onChange={(e) => setDay(e.target.value || todayInSalon())}
                className="tabular"
              />
            </div>
            {day !== todayInSalon() && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setDay(todayInSalon())}
              >
                Today
              </Button>
            )}
          </div>
        )}

        {services.isLoading ? (
          <SkeletonRows rows={5} />
        ) : services.error ? (
          <ErrorState
            error={services.error}
            onRetry={() => services.refetch()}
          />
        ) : !data || data.rows.length === 0 ? (
          <EmptyState
            title={
              scope === "day"
                ? `Nothing billed on ${day}`
                : scope === "month"
                  ? `Nothing billed in ${monthLabel(period)}`
                  : "Nothing billed to them yet"
            }
            hint="Services credited to this person on a bill appear here."
          />
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Tile
                label="Services performed"
                value={String(data.totals.times)}
                hint={`${data.totals.services} different service${
                  data.totals.services === 1 ? "" : "s"
                }`}
              />
              <Tile
                label="Revenue generated"
                value={formatMoney(data.totals.revenue)}
                hint="Membership work at full price"
              />
              <Tile
                label="Commission earned"
                value={formatMoney(data.totals.commission)}
                accent
              />
              {/* Separate from commission on purpose: this is the customer's
                  money, already handed over, not a payout the salon owes. */}
              <Tile
                label="Tips received"
                value={formatMoney(data.totals.tips)}
                hint="Paid by customers"
              />
            </div>

            {/* PHONE: one block per service. Seven numeric columns inside a
                dialog is the worst case for sideways scrolling in the app. */}
            <ul className="divide-y divide-line-soft md:hidden">
              {data.rows.map((row) => (
                <li
                  key={`m-${row.itemType}-${row.serviceId ?? row.name}`}
                  className="py-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 flex-1 text-sm text-cream">
                      {row.name}
                      {/* A plan sold at the counter is a real sale and is
                          credited like one - but it is not a service, and
                          reading it as one would overstate the menu. */}
                      {row.itemType === "membership" && (
                        <span className="ml-2 text-[0.7rem] text-gold">
                          membership
                        </span>
                      )}
                    </p>
                    <span className="tabular shrink-0 text-sm text-cream">
                      {formatMoney(row.revenue)}
                    </span>
                  </div>

                  <p className="tabular mt-1 text-xs text-dim">
                    {row.times}× · {row.bills} bill
                    {row.bills === 1 ? "" : "s"} ·{" "}
                    <span className="text-gold">
                      {formatMoney(row.commission)}
                    </span>{" "}
                    commission
                    {Number(row.tips) > 0 && ` · ${formatMoney(row.tips)} tips`}
                  </p>
                  <p className="mt-0.5 text-xs text-dim">
                    Last done {formatDate(row.lastPerformedAt)}
                  </p>
                </li>
              ))}
            </ul>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[42rem] text-sm">
                <thead>
                  <tr className="border-b border-line text-left">
                    <Th>Service</Th>
                    <Th align="right">Times</Th>
                    <Th align="right">Bills</Th>
                    <Th align="right">Revenue</Th>
                    <Th align="right">Commission</Th>
                    <Th align="right">Tips</Th>
                    <Th>Last done</Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {data.rows.map((row) => (
                    <tr
                      key={`${row.itemType}-${row.serviceId ?? row.name}`}
                      className="hover:bg-card-hover"
                    >
                      <td className="py-2.5 pr-3 text-cream">
                        {row.name}
                        {/* A plan sold at the counter is a real sale and is
                            credited like one - but it is not a service, and
                            reading it as one would overstate the menu. */}
                        {row.itemType === "membership" && (
                          <span className="ml-2 text-[0.7rem] text-gold">
                            membership
                          </span>
                        )}
                      </td>
                      <td className="tabular py-2.5 pr-3 text-right font-medium text-cream">
                        {row.times}
                      </td>
                      <td className="tabular py-2.5 pr-3 text-right text-dim">
                        {row.bills}
                      </td>
                      <td className="tabular py-2.5 pr-3 text-right text-cream">
                        {formatMoney(row.revenue)}
                      </td>
                      <td className="tabular py-2.5 pr-3 text-right text-gold">
                        {formatMoney(row.commission)}
                      </td>
                      <td className="tabular py-2.5 pr-3 text-right text-dim">
                        {Number(row.tips) > 0 ? formatMoney(row.tips) : "-"}
                      </td>
                      <td className="py-2.5 text-dim">
                        {formatDate(row.lastPerformedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* `times` counts quantity and `bills` counts invoices, and they
                differ whenever two of the same service go on one bill. Saying
                so beats an owner working it out from a mismatch. */}
            <p className="text-xs text-dim">
              Times counts each service performed; bills counts the invoices
              they appeared on. Voided bills are excluded.
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}

function Tile({
  label,
  value,
  hint,
  accent,
}: {
  label: string;
  value: string;
  hint?: string;
  accent?: boolean;
}) {
  return (
    <div className="rounded-lg border border-line bg-bg/40 px-4 py-3">
      <p className="text-[0.7rem] tracking-wider text-gold/75 uppercase">
        {label}
      </p>
      <p
        className={cn(
          "tabular mt-1 text-xl font-bold",
          accent ? "text-gold" : "text-cream",
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-dim">{hint}</p>}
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
      className={`py-2 pr-3 text-xs font-medium tracking-wider text-gold/75 uppercase ${
        align === "right" ? "text-right" : "text-left"
      }`}
    >
      {children}
    </th>
  );
}
