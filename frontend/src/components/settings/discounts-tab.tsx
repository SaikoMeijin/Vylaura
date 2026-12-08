"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import {
  useDeleteDiscountRule,
  useDiscountRules,
  useSaveDiscountRule,
  type DiscountRuleInput,
} from "@/hooks/use-discount-rules";
import type { DiscountRule } from "@/types/catalog";
import { formatDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Input, Label, Select } from "@/components/ui/field";
import { SkeletonRows } from "@/components/ui/skeleton";
import { EmptyState, ErrorNote, ErrorState } from "@/components/ui/states";
import { FieldError } from "@/components/services/service-dialog";
import {
  RecordCard,
  RecordCardActions,
  RecordCardHeader,
  RecordCardList,
  RecordFields,
} from "@/components/ui/record-card";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function DiscountsTab() {
  const rules = useDiscountRules();
  const save = useSaveDiscountRule();
  const remove = useDeleteDiscountRule();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<DiscountRule | null>(null);

  const rows = rules.data ?? [];

  function closeDialog() {
    setCreating(false);
    setEditing(null);
    save.reset();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-xl text-sm leading-relaxed text-dim">
          Off-peak and seasonal discounts are offered on the billing screen and
          the receptionist applies them bill by bill. Only one discount can
          apply to a bill, even when several are live at the same time. Times
          are read in salon-local time, not the browser&apos;s.
        </p>
        <Button variant="primary" onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" />
          Add rule
        </Button>
      </div>

      <Card className="overflow-hidden">
        {rules.isLoading ? (
          <SkeletonRows rows={4} />
        ) : rules.error ? (
          <ErrorState error={rules.error} onRetry={() => rules.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No discount rules"
            hint="Add an off-peak window to bring customers in during quiet hours."
            action={
              <Button
                size="sm"
                variant="primary"
                onClick={() => setCreating(true)}
              >
                Add the first rule
              </Button>
            }
          />
        ) : (
          <>
          {/* PHONE: one card per rule. */}
          <div className="p-3 md:hidden">
            <RecordCardList>
              {rows.map((r) => (
                <RecordCard
                  key={r.id}
                  className={r.isActive ? undefined : "opacity-55"}
                >
                  <RecordCardHeader
                    title={r.name}
                    subtitle={
                      <Badge className="border-line bg-card-hover text-dim">
                        {r.type === "off_peak" ? "Off-peak" : "Seasonal"}
                      </Badge>
                    }
                    trailing={
                      <div className="tabular text-base font-semibold text-gold">
                        {r.percentOff}%
                      </div>
                    }
                  />

                  <RecordFields
                    columns={2}
                    items={[
                      {
                        label: "When",
                        value: (
                          <span className="whitespace-normal">
                            {r.startTime && r.endTime
                              ? `${r.startTime}–${r.endTime}`
                              : "All day"}
                            {r.daysOfWeek && r.daysOfWeek.length > 0 && (
                              <span className="block text-xs text-dim">
                                {r.daysOfWeek.map((d) => DAYS[d]).join(", ")}
                              </span>
                            )}
                          </span>
                        ),
                      },
                      {
                        label: "Dates",
                        value: (
                          <span className="whitespace-normal">
                            {r.startsOn || r.endsOn
                              ? `${r.startsOn ? formatDate(r.startsOn) : "-"} → ${
                                  r.endsOn ? formatDate(r.endsOn) : "-"
                                }`
                              : "Always"}
                          </span>
                        ),
                      },
                    ]}
                  />

                  <RecordCardActions>
                    <Button size="sm" onClick={() => setEditing(r)}>
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={remove.isPending}
                      onClick={() => {
                        if (window.confirm(`Remove "${r.name}"?`)) {
                          remove.mutate(r.id);
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                      Remove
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
                  <Th>Name</Th>
                  <Th>Type</Th>
                  <Th>Off</Th>
                  <Th>When</Th>
                  <Th>Dates</Th>
                  <th className="w-20" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    className={r.isActive ? "hover:bg-card-hover" : "opacity-55"}
                  >
                    <td className="py-3 pr-3 pl-4 font-medium text-cream">
                      {r.name}
                    </td>
                    <td className="py-3 pr-3">
                      <Badge className="border-line bg-card-hover text-dim">
                        {r.type === "off_peak" ? "Off-peak" : "Seasonal"}
                      </Badge>
                    </td>
                    <td className="tabular py-3 pr-3 text-gold">
                      {r.percentOff}%
                    </td>
                    <td className="py-3 pr-3 text-dim">
                      {r.startTime && r.endTime
                        ? `${r.startTime}–${r.endTime}`
                        : "All day"}
                      {r.daysOfWeek && r.daysOfWeek.length > 0 && (
                        <span className="block text-xs">
                          {r.daysOfWeek.map((d) => DAYS[d]).join(", ")}
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-3 text-dim">
                      {r.startsOn || r.endsOn
                        ? `${r.startsOn ? formatDate(r.startsOn) : "-"} → ${
                            r.endsOn ? formatDate(r.endsOn) : "-"
                          }`
                        : "Always"}
                    </td>
                    <td className="py-3 pr-4">
                      <div className="flex justify-end gap-0.5">
                        <button
                          type="button"
                          aria-label={`Edit ${r.name}`}
                          onClick={() => setEditing(r)}
                          className="rounded p-2 text-dim hover:bg-card-hover hover:text-gold"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${r.name}`}
                          disabled={remove.isPending}
                          onClick={() => {
                            if (window.confirm(`Remove "${r.name}"?`)) {
                              remove.mutate(r.id);
                            }
                          }}
                          className="rounded p-2 text-dim hover:bg-error-wash hover:text-error"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Card>

      {(creating || editing) && (
        <RuleDialog
          /* Remounts between a create and an edit, so the form never opens
             carrying the previous rule's values. */
          key={editing?.id ?? "new"}
          rule={editing ?? undefined}
          isPending={save.isPending}
          error={save.error}
          onClose={closeDialog}
          onSave={(input) =>
            save.mutate(
              { id: editing?.id, input },
              { onSuccess: closeDialog },
            )
          }
        />
      )}
    </div>
  );
}

/**
 * Postgres `time` columns come back as "13:00:00", but <input type="time">
 * and the HHMM check below both want "13:00". Without this trim, opening an
 * existing off-peak rule showed a valid-looking form with the save button
 * permanently disabled.
 */
function toHhmm(value: string | null, fallback: string): string {
  return value ? value.slice(0, 5) : fallback;
}

function RuleDialog({
  rule,
  onClose,
  onSave,
  isPending,
  error,
}: {
  /** Undefined when creating. */
  rule?: DiscountRule;
  onClose: () => void;
  onSave: (input: DiscountRuleInput) => void;
  isPending: boolean;
  error: unknown;
}) {
  const [type, setType] = useState<"off_peak" | "seasonal">(
    rule?.type ?? "off_peak",
  );
  const [name, setName] = useState(rule?.name ?? "");
  const [percentOff, setPercentOff] = useState(rule?.percentOff ?? "15");
  /* null means every day, which is an empty selection here. */
  const [days, setDays] = useState<number[]>(
    rule ? (rule.daysOfWeek ?? []) : [1, 2, 3, 4, 5],
  );
  const [startTime, setStartTime] = useState(
    toHhmm(rule?.startTime ?? null, "13:00"),
  );
  const [endTime, setEndTime] = useState(
    toHhmm(rule?.endTime ?? null, "16:00"),
  );
  const [startsOn, setStartsOn] = useState(rule?.startsOn ?? "");
  const [endsOn, setEndsOn] = useState(rule?.endsOn ?? "");
  const [touched, setTouched] = useState(false);

  const isOffPeak = type === "off_peak";
  const noName = name.trim().length === 0;
  const badPercent = !PERCENT.test(percentOff);
  const badTimes =
    isOffPeak && (!HHMM.test(startTime) || !HHMM.test(endTime));

  return (
    <Modal
      title={rule ? `Edit ${rule.name}` : "Add discount rule"}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="dr-type">Type</Label>
          <Select
            id="dr-type"
            value={type}
            /* The kind of rule is fixed once created - PATCH does not accept
               it, because off-peak and seasonal mean different things about
               the fields below. Delete and re-add to change it. */
            disabled={Boolean(rule)}
            onChange={(e) =>
              setType(e.target.value as "off_peak" | "seasonal")
            }
          >
            <option value="off_peak">Off-peak, for quiet hours</option>
            <option value="seasonal">Seasonal, for a date range</option>
          </Select>
          {rule && (
            <p className="text-xs text-dim">
              The type cannot be changed. Remove the rule and add a new one
              instead.
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="dr-name">Name</Label>
          <Input
            id="dr-name"
            autoFocus
            placeholder={
              isOffPeak ? "e.g. Afternoon Off-Peak" : "e.g. Diwali Offer"
            }
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setTouched(true);
            }}
          />
          {touched && noName && <FieldError message="Enter a name." />}
          <p className="text-xs text-dim">
            The customer sees this on their bill.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="dr-percent">Percent off</Label>
          <div className="flex items-center gap-2">
            <Input
              id="dr-percent"
              inputMode="decimal"
              className="tabular"
              value={percentOff}
              onChange={(e) => setPercentOff(e.target.value)}
            />
            <span className="text-sm text-dim">%</span>
          </div>
          {touched && badPercent && (
            <FieldError message="Enter a percentage like 15 or 15.00" />
          )}
          <p className="text-xs text-dim">
            Discounts stack additively and never apply to products.
          </p>
        </div>

        {isOffPeak && (
          <>
            <div className="space-y-1.5">
              <Label>Days</Label>
              <div className="flex flex-wrap gap-1.5">
                {DAYS.map((label, index) => {
                  const on = days.includes(index);
                  return (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        setDays((prev) =>
                          prev.includes(index)
                            ? prev.filter((d) => d !== index)
                            : [...prev, index].sort(),
                        )
                      }
                      className={`rounded-lg border px-3 py-2 text-xs transition-colors ${
                        on
                          ? "border-gold/45 bg-gold-wash text-gold"
                          : "border-line text-dim hover:text-cream"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-dim">
                Leave all selected for every day.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="dr-start">From</Label>
                <Input
                  id="dr-start"
                  type="time"
                  className="tabular"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dr-end">To</Label>
                <Input
                  id="dr-end"
                  type="time"
                  className="tabular"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </div>
            </div>
            {touched && badTimes && (
              <FieldError message="Set both a start and an end time." />
            )}
          </>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="dr-from">Starts on (optional)</Label>
            <Input
              id="dr-from"
              type="date"
              value={startsOn}
              onChange={(e) => setStartsOn(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dr-to">Ends on (optional)</Label>
            <Input
              id="dr-to"
              type="date"
              value={endsOn}
              onChange={(e) => setEndsOn(e.target.value)}
            />
          </div>
        </div>

        <ErrorNote error={error} />

        <div className="flex gap-2 pt-1">
          <Button type="button" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            className="flex-1"
            disabled={isPending || noName || badPercent || badTimes}
            onClick={() => {
              setTouched(true);
              onSave({
                type,
                name: name.trim(),
                percentOff,
                daysOfWeek: isOffPeak && days.length > 0 ? days : null,
                startTime: isOffPeak ? startTime : null,
                endTime: isOffPeak ? endTime : null,
                startsOn: startsOn || null,
                endsOn: endsOn || null,
              });
            }}
          >
            {isPending ? "Saving…" : rule ? "Save changes" : "Add rule"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return (
    <th className="py-2.5 pr-3 text-left text-xs font-medium tracking-wider text-gold/75 uppercase first:pl-4">
      {children}
    </th>
  );
}
