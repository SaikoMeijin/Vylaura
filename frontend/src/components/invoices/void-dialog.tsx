"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";
import { ErrorNote } from "@/components/ui/states";

/**
 * Voiding is not deleting. The invoice stays in the register, and the reason
 * is stored with it - so an owner can later tell a mis-keyed bill apart from a
 * refund. The server reverses stock, customer counters and staff performance.
 */
export function VoidDialog({
  invoiceNumber,
  onConfirm,
  onCancel,
  isPending,
  error,
}: {
  invoiceNumber: string;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
  isPending: boolean;
  error: unknown;
}) {
  const [reason, setReason] = useState("");

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Void invoice ${invoiceNumber}`}
      className="fixed inset-0 z-50 flex items-center justify-center px-5"
    >
      <button
        type="button"
        aria-label="Cancel"
        onClick={onCancel}
        className="absolute inset-0 bg-black/70"
      />

      <div className="relative w-full max-w-sm rounded-xl border border-line bg-card p-6">
        <h2 className="text-base font-semibold text-cream">
          Void {invoiceNumber}?
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-dim">
          This reverses the stock, the customer&apos;s visit count and the
          staff&apos;s performance for this bill. The invoice stays visible,
          marked as voided.
        </p>

        <div className="mt-5 space-y-1.5">
          <Label htmlFor="void-reason">Reason</Label>
          <Input
            id="void-reason"
            autoFocus
            placeholder="e.g. Wrong services billed"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        <div className="mt-4">
          <ErrorNote error={error} />
        </div>

        <div className="mt-5 flex gap-2">
          <Button className="flex-1" onClick={onCancel} disabled={isPending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            className="flex-1"
            disabled={reason.trim().length < 3 || isPending}
            onClick={() => onConfirm(reason.trim())}
          >
            {isPending ? "Voiding…" : "Void invoice"}
          </Button>
        </div>
      </div>
    </div>
  );
}
