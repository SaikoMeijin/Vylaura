"use client";

import { useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import {
  useAttendanceSheet,
  useClearAttendance,
  useMarkAttendance,
} from "@/hooks/use-attendance";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Label } from "@/components/ui/field";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { SkeletonRows } from "@/components/ui/skeleton";
import { EmptyState, ErrorNote, ErrorState } from "@/components/ui/states";
import type { AttendancePerson, AttendanceStatus } from "@/types/attendance";

/** Today in salon time, as the API wants it. */
function todayInSalon(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** "2026-09-10T09:30:00.000Z" -> "09:30" in salon time, for an input value. */
function toLocalTimeInput(iso: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

const STATUS_STYLE: Record<AttendanceStatus, string> = {
  present: "border-success/35 bg-success-wash text-success",
  absent: "border-error/35 bg-error-wash text-error",
  leave: "border-line bg-card-hover text-dim",
};

export default function AttendancePage() {
  const [date, setDate] = useState(todayInSalon);
  const sheet = useAttendanceSheet(date);
  const mark = useMarkAttendance();
  const clear = useClearAttendance();

  const people = useMemo(() => sheet.data?.people ?? [], [sheet.data]);
  const summary = sheet.data?.summary;

  const isToday = date === todayInSalon();

  return (
    <div className="px-5 py-6 md:px-8">
      <PageHeader
        title="Attendance"
        subtitle="Who came in, and when"
        action={
          <div className="flex items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="attendance-date">Day</Label>
              <Input
                id="attendance-date"
                type="date"
                value={date}
                /* No max: a salon catching up marks yesterday, and there is no
                   reason to stop somebody recording a day in advance either. */
                onChange={(e) => setDate(e.target.value || todayInSalon())}
                className="tabular"
              />
            </div>
            {!isToday && (
              <Button variant="ghost" onClick={() => setDate(todayInSalon())}>
                Today
              </Button>
            )}
          </div>
        }
      />

      {summary && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard label="Present" value={String(summary.present)} accent />
          <KpiCard label="Absent" value={String(summary.absent)} />
          <KpiCard label="On leave" value={String(summary.leave)} />
          {/*
            * The number that says whether the sheet is finished. Unmarked is
            * NOT absent, and showing it as its own figure is what stops a
            * half-filled sheet reading as a day nobody turned up.
            */}
          <KpiCard
            label="Not marked yet"
            value={String(summary.unmarked)}
            hint={
              summary.unmarked === 0
                ? "Everyone accounted for"
                : "Still to be recorded"
            }
          />
        </div>
      )}

      <ErrorNote error={mark.error ?? clear.error} />

      <Card className="mt-3 overflow-hidden">
        {sheet.isLoading ? (
          <SkeletonRows rows={6} />
        ) : sheet.error ? (
          <ErrorState error={sheet.error} onRetry={() => sheet.refetch()} />
        ) : people.length === 0 ? (
          <EmptyState
            title="No staff at this branch"
            hint="Add the people who work here on the Staff page first."
          />
        ) : (
          <div className="divide-y divide-line-soft">
            {people.map((person) => (
              <PersonRow
                key={person.staffId}
                person={person}
                date={date}
                isSaving={mark.isPending || clear.isPending}
                onMark={(input) => mark.mutate({ ...input, staffId: person.staffId, date })}
                onClear={() => clear.mutate({ staffId: person.staffId, date })}
              />
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function PersonRow({
  person,
  date,
  isSaving,
  onMark,
  onClear,
}: {
  person: AttendancePerson;
  date: string;
  isSaving: boolean;
  onMark: (input: {
    status: AttendanceStatus;
    checkIn?: string | null;
    checkOut?: string | null;
  }) => void;
  onClear: () => void;
}) {
  /*
   * Times are LOCAL DRAFT STATE, not derived on every render.
   *
   * Reading straight from the server value would rewrite the field under the
   * cursor the moment a refetch landed, which on a shared desk happens while
   * somebody is mid-type.
   */
  const [checkIn, setCheckIn] = useState(() => toLocalTimeInput(person.checkInAt));
  const [checkOut, setCheckOut] = useState(() => toLocalTimeInput(person.checkOutAt));

  const away = person.status === "absent" || person.status === "leave";

  function save(status: AttendanceStatus) {
    // Absent and on-leave carry no shift - the server refuses times on them,
    // so they are dropped here rather than sent and rejected.
    if (status !== "present") {
      onMark({ status, checkIn: null, checkOut: null });
      return;
    }
    onMark({
      status,
      checkIn: checkIn || null,
      checkOut: checkOut || null,
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5 md:px-5">
      <div className="min-w-[9rem] flex-1">
        <p className="text-sm font-medium text-cream">{person.staffName}</p>
        <p className="mt-0.5 text-xs text-dim">
          {person.status === null ? (
            "Not marked yet"
          ) : person.hours ? (
            <span className="tabular">{person.hours} hours</span>
          ) : person.status === "present" ? (
            "Still in"
          ) : (
            person.status === "absent" ? "Did not come in" : "On leave"
          )}
        </p>
      </div>

      {/* The time pair takes the full width on a phone so the two fields sit
          side by side with room to tap, instead of being squeezed beside the
          name. */}
      {!away && (
        <div className="flex w-full items-end gap-2 md:w-auto [&>*]:flex-1 md:[&>*]:flex-none">
          <div className="space-y-1">
            <Label htmlFor={`in-${person.staffId}`}>In</Label>
            <Input
              id={`in-${person.staffId}`}
              type="time"
              value={checkIn}
              onChange={(e) => setCheckIn(e.target.value)}
              className="tabular w-full md:w-[7.5rem]"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`out-${person.staffId}`}>Out</Label>
            <Input
              id={`out-${person.staffId}`}
              type="time"
              value={checkOut}
              onChange={(e) => setCheckOut(e.target.value)}
              className="tabular w-full md:w-[7.5rem]"
            />
          </div>
        </div>
      )}

      {/* Present / Absent / Leave span the row on a phone. These are the three
          taps this screen exists for, and at 60px wide they were the smallest
          targets on it. */}
      <div className="flex w-full flex-wrap items-center gap-1.5 md:w-auto">
        {person.status && (
          <Badge className={STATUS_STYLE[person.status]}>
            {person.status === "present"
              ? "Present"
              : person.status === "absent"
                ? "Absent"
                : "Leave"}
          </Badge>
        )}

        <Button
          size="sm"
          className="flex-1 md:flex-none"
          variant={person.status === "present" ? "primary" : "outline"}
          disabled={isSaving}
          onClick={() => save("present")}
        >
          {person.status === "present" ? "Save" : "Present"}
        </Button>
        <Button
          size="sm"
          className="flex-1 md:flex-none"
          variant="ghost"
          disabled={isSaving}
          onClick={() => save("absent")}
        >
          Absent
        </Button>
        <Button
          size="sm"
          className="flex-1 md:flex-none"
          variant="ghost"
          disabled={isSaving}
          onClick={() => save("leave")}
        >
          Leave
        </Button>

        {/* Undo, so a mis-tap goes back to unmarked rather than being stuck as
            a wrong answer somebody has to remember to correct. */}
        {person.status && (
          <button
            type="button"
            aria-label={`Clear ${person.staffName}'s mark for ${date}`}
            title="Clear this mark"
            disabled={isSaving}
            onClick={onClear}
            className="rounded p-1.5 text-dim hover:bg-card-hover hover:text-gold disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

