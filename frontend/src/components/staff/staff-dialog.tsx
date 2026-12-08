"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";
import { ErrorNote } from "@/components/ui/states";
import { FieldError } from "@/components/services/service-dialog";
import type { StaffInput } from "@/hooks/use-staff";
import type { Staff } from "@/types/staff";

const RATE = /^\d{1,3}(\.\d{1,2})?$/;

export function StaffDialog({
  staff,
  onClose,
  onSave,
  isPending,
  error,
}: {
  staff?: Staff;
  onClose: () => void;
  onSave: (input: StaffInput) => void;
  isPending: boolean;
  error: unknown;
}) {
  const [name, setName] = useState(staff?.name ?? "");
  const [phone, setPhone] = useState(staff?.phone ?? "");
  const [rate, setRate] = useState(staff?.commissionRate ?? "5");
  const [touched, setTouched] = useState(false);

  const noName = name.trim().length === 0;
  const badRate = !RATE.test(rate);

  return (
    <Modal
      title={staff ? `Edit ${staff.name}` : "Add staff member"}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="staff-name">Name</Label>
          <Input
            id="staff-name"
            autoFocus
            placeholder="e.g. Ramesh"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {touched && noName && <FieldError message="Enter a name." />}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="staff-phone">Phone (optional)</Label>
          <Input
            id="staff-phone"
            type="tel"
            inputMode="tel"
            placeholder="10-digit mobile"
            className="tabular"
            value={phone ?? ""}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="staff-rate">Commission rate</Label>
          <div className="flex items-center gap-2">
            <Input
              id="staff-rate"
              inputMode="decimal"
              placeholder="5"
              className="tabular"
              value={rate}
              onChange={(e) => {
                setRate(e.target.value);
                setTouched(true);
              }}
            />
            <span className="text-sm text-dim">%</span>
          </div>
          {touched && badRate && (
            <FieldError message="Enter a rate like 5 or 5.00" />
          )}
          <p className="text-xs text-dim">
            Taken on the line total after discount, and frozen onto the invoice
            at billing. Products never earn commission.
          </p>
        </div>

        {/* Barbers without a login are the normal case - staff is a separate
            table from app_user precisely so they can exist without one. */}
        {staff && !staff.hasLogin && (
          <p className="rounded-lg border border-line bg-card-hover px-3.5 py-2.5 text-xs text-dim">
            This person has no login. That is fine: they can be assigned to
            services and earn commission without ever signing in.
          </p>
        )}

        <ErrorNote error={error} />

        <div className="flex gap-2 pt-1">
          <Button type="button" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            className="flex-1"
            disabled={isPending || noName || badRate}
            onClick={() => {
              setTouched(true);
              onSave({
                name: name.trim(),
                phone: phone?.trim() ? phone.trim() : null,
                commissionRate: rate,
              });
            }}
          >
            {isPending ? "Saving…" : staff ? "Save changes" : "Add staff"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
