"use client";

import { useState } from "react";
import { CheckCircle2, Download, Plus } from "lucide-react";
import { downloadFile } from "@/lib/api/client";
import { formatDateTime, formatMoney } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorNote } from "@/components/ui/states";
import type { CreatedInvoice } from "@/types/billing";

const LABEL = { cash: "Cash", upi: "UPI", card: "Card" } as const;

export function BillSuccess({
  invoice,
  onNewBill,
}: {
  invoice: CreatedInvoice;
  onNewBill: () => void;
}) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  /* A split bill names every method it was paid with. "Paid by UPI" on a bill
     half settled in notes is the receipt failing at its only job. */
  const paidBy = invoice.paymentSplit
    ? (["cash", "upi", "card"] as const)
        .filter((m) => Number(invoice.paymentSplit![m]) > 0)
        .map((m) => `${LABEL[m]} ${formatMoney(invoice.paymentSplit![m])}`)
        .join(" + ")
    : LABEL[invoice.paymentMethod];

  async function download() {
    setDownloading(true);
    setError(null);
    try {
      /*
       * The PDF is a stream behind the Authorization header, not a public
       * URL - a plain link would send no token and get a 401. downloadFile
       * fetches it as a blob and saves it.
       */
      await downloadFile(
        `/billing/invoices/${invoice.id}/pdf`,
        `${invoice.invoiceNumber}.pdf`,
      );
    } catch (err) {
      setError(err);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <Card className="p-6 text-center">
      <CheckCircle2
        className="mx-auto h-10 w-10 text-success"
        aria-hidden="true"
      />

      <h2 className="mt-4 text-lg font-semibold text-cream">
        {invoice.enteredAt ? "Missed bill saved" : "Bill generated"}
      </h2>

      <p className="mt-1 font-mono text-sm text-muted">
        {invoice.invoiceNumber}
      </p>

      <p className="tabular mt-4 text-3xl font-bold text-gold">
        {formatMoney(invoice.total)}
      </p>
      <p className="mt-1 text-xs text-dim">Paid by {paidBy}</p>

      {/* The date it was RECORDED under, which is the whole point of having
          entered it late - and the one thing worth checking before moving on. */}
      {invoice.enteredAt && (
        <p className="mt-3 rounded-lg border border-gold/30 bg-gold-wash px-3.5 py-2.5 text-xs leading-relaxed text-cream">
          Recorded on{" "}
          <span className="tabular">{formatDateTime(invoice.createdAt)}</span>.
          It counts towards that day and month.
        </p>
      )}

      <p className="mt-4 text-xs leading-relaxed text-dim">
        {invoice.whatsappQueued
          ? "The bill and Google review link are on their way over WhatsApp."
          : invoice.enteredAt
            ? "No WhatsApp message - this bill was entered after the visit."
            : "No WhatsApp message. This was an anonymous walk-in."}
      </p>

      {error ? (
        <div className="mt-4 text-left">
          <ErrorNote error={error} />
        </div>
      ) : null}

      <div className="mt-6 space-y-2">
        <Button
          variant="outline"
          size="lg"
          className="w-full"
          onClick={download}
          disabled={downloading}
        >
          <Download className="h-4 w-4" />
          {downloading ? "Preparing…" : "Download invoice"}
        </Button>

        <Button
          variant="primary"
          size="lg"
          className="w-full"
          onClick={onNewBill}
          autoFocus
        >
          <Plus className="h-4 w-4" />
          New bill
        </Button>
      </div>
    </Card>
  );
}
