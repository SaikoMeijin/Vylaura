"use client";

import { formatDateTime, formatMoney, formatPhone } from "@/lib/format";
import { useInvoiceDetail } from "@/hooks/use-invoices";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";

const PAYMENT_LABEL = { cash: "Cash", upi: "UPI", card: "Card" } as const;

export function InvoiceDetailRow({ invoiceId }: { invoiceId: string }) {
  const detail = useInvoiceDetail(invoiceId);

  if (detail.isLoading) {
    return (
      <div className="space-y-2 bg-bg/40 p-4">
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-5 w-1/2" />
      </div>
    );
  }

  if (detail.error || !detail.data) {
    return (
      <div className="bg-bg/40">
        <ErrorState error={detail.error} onRetry={() => detail.refetch()} />
      </div>
    );
  }

  const { invoice, customer, branch, createdByName, lines } = detail.data;
  const { applied, removed } = invoice.discountBreakdown;

  /*
   * What membership allowances covered on this bill.
   *
   * Without this line the totals visibly do not add up: a bill with a Rs 748
   * allowance read "Subtotal 2,146 · Royal benefit −300 · Total 1,398", and
   * anyone checking the arithmetic at the counter lands 748 short with nothing
   * on screen to explain it.
   *
   * Summed in PAISE. Money is a string end to end - Number() here only ever
   * feeds the conversion, never a float total.
   */
  const benefitPaise = lines.reduce(
    (total, l) => total + Math.round(Number(l.benefitAmount) * 100),
    0,
  );

  /** Tips on this bill. Summed in paise, and never part of totalAmount. */
  const tipPaise = lines.reduce(
    (total, l) => total + Math.round(Number(l.tipAmount ?? "0") * 100),
    0,
  );

  return (
    <div className="space-y-4 bg-bg/40 p-4">
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-dim">
        <span>
          {customer ? (
            <>
              <span className="text-cream">{customer.name}</span>
              <span className="tabular"> · {formatPhone(customer.phone)}</span>
            </>
          ) : (
            "Walk-in, no customer record"
          )}
        </span>
        <span>
          {branch.code} · {branch.name}
        </span>
        {createdByName && <span>Billed by {createdByName}</span>}
        {/* Dated when the visit happened, keyed in later. Both facts matter
            and neither substitutes for the other. */}
        {invoice.enteredAt && (
          <span className="text-gold">
            Missed bill, entered {formatDateTime(invoice.enteredAt)}
          </span>
        )}
      </div>

      {invoice.status === "voided" && (
        <div className="rounded-lg border border-error/40 bg-error-wash px-3.5 py-2.5">
          <p className="text-sm font-medium text-cream">
            Voided {invoice.voidedAt ? formatDateTime(invoice.voidedAt) : ""}
          </p>
          {invoice.voidReason && (
            <p className="mt-0.5 text-xs text-dim">{invoice.voidReason}</p>
          )}
        </div>
      )}

      {/*
        * PHONE: the lines as a stacked list.
        *
        * Five columns at 34rem still scrolls sideways inside an already
        * narrow card. The quantity and unit price fold into one line under
        * the item name - "2 × ₹300" is how the figure is read aloud anyway.
        */}
      <ul className="divide-y divide-line-soft md:hidden">
        {lines.map((line) => (
          <li key={line.id} className="flex items-start gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-cream">{line.name}</p>
              <p className="tabular text-xs text-dim">
                {/* Staff joined server-side since G6, so someone who has
                    since left still resolves to their real name. */}
                {line.staffName ?? "-"} · {line.quantity} ×{" "}
                {formatMoney(line.unitPrice)}
              </p>
            </div>
            <span className="tabular shrink-0 text-sm text-cream">
              {formatMoney(line.lineTotal)}
            </span>
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[34rem] text-sm">
          <thead>
            <tr className="border-b border-line-soft text-left">
              <th className="pb-2 pr-3 text-xs font-medium tracking-wider text-gold/75 uppercase">
                Item
              </th>
              <th className="pb-2 pr-3 text-xs font-medium tracking-wider text-gold/75 uppercase">
                Staff
              </th>
              <th className="pb-2 pr-3 text-right text-xs font-medium tracking-wider text-gold/75 uppercase">
                Qty
              </th>
              <th className="pb-2 pr-3 text-right text-xs font-medium tracking-wider text-gold/75 uppercase">
                Price
              </th>
              <th className="pb-2 text-right text-xs font-medium tracking-wider text-gold/75 uppercase">
                Total
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {lines.map((line) => (
              <tr key={line.id}>
                <td className="py-2 pr-3 text-cream">{line.name}</td>
                <td className="py-2 pr-3 text-dim">
                  {/* Joined server-side since G6, so someone who has since
                      left still resolves to their real name. */}
                  {line.staffName ?? "-"}
                </td>
                <td className="tabular py-2 pr-3 text-right text-dim">
                  {line.quantity}
                </td>
                <td className="tabular py-2 pr-3 text-right text-dim">
                  {formatMoney(line.unitPrice)}
                </td>
                <td className="tabular py-2 text-right text-cream">
                  {formatMoney(line.lineTotal)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Full width on a phone. A max-w-xs column hugging the right edge of a
          390px screen leaves the labels truncating for no reason. */}
      <div className="space-y-1.5 text-sm md:ml-auto md:max-w-xs">
        <Row label="Subtotal" value={formatMoney(invoice.subtotal)} />

        {/* Above the discounts and in gold, not green: an allowance is
            something the customer bought, a discount is something the salon
            gave away. The bill summary and the PDF draw the same distinction. */}
        {benefitPaise > 0 && (
          <Row
            label="Membership benefits"
            value={`−${formatMoney((benefitPaise / 100).toFixed(2))}`}
            tone="gold"
          />
        )}

        {applied.map((d) => (
          <Row
            key={`${d.ruleId ?? d.name}-applied`}
            /* The percentage only when there is one - a flat member benefit
               and a mixed-rate service offer both carry 0.00. */
            label={Number(d.percentOff) > 0 ? `${d.name} (${d.percentOff}%)` : d.name}
            value={`−${formatMoney(d.amount)}`}
            tone="success"
          />
        ))}

        {/* What the receptionist switched off. Stored so an owner can tell
            "the window had closed" apart from "someone removed it". */}
        {removed.map((d) => (
          <Row
            key={`${d.ruleId ?? d.name}-removed`}
            label={
              Number(d.percentOff) > 0
                ? `${d.name} (${d.percentOff}%), removed`
                : `${d.name}, removed`
            }
            value={`−${formatMoney(d.amount)}`}
            tone="muted"
          />
        ))}

        <div className="flex items-baseline justify-between border-t border-line pt-2">
          <span className="font-semibold text-cream">Total</span>
          <span className="tabular text-lg font-bold text-gold">
            {formatMoney(invoice.totalAmount)}
          </span>
        </div>

        {/*
          * TIPS, BELOW THE TOTAL AND OUTSIDE IT.
          *
          * The total is what the salon charged and must not include a tip. But
          * somebody reconciling the till counted the tip money too, so the
          * amount actually collected is spelled out rather than left to be
          * worked out. Absent entirely on an untipped bill.
          */}
        {tipPaise > 0 && (
          <>
            <Row
              label="Tip (not part of the bill)"
              value={formatMoney((tipPaise / 100).toFixed(2))}
            />
            <Row
              label="Collected"
              value={formatMoney(
                (
                  (Math.round(Number(invoice.totalAmount) * 100) + tipPaise) /
                  100
                ).toFixed(2),
              )}
            />
          </>
        )}

        {/*
          * Every method the bill was settled with, and how much went each way.
          *
          * This is the view somebody opens when the till is short. A single
          * "cash" on a bill half paid by UPI is exactly the row that would
          * send them looking for money that was never in the drawer.
          */}
        {invoice.paymentSplit ? (
          (["cash", "upi", "card"] as const)
            .filter((m) => Number(invoice.paymentSplit![m]) > 0)
            .map((m) => (
              <Row
                key={m}
                label={`Paid by ${PAYMENT_LABEL[m]}`}
                value={formatMoney(invoice.paymentSplit![m])}
              />
            ))
        ) : (
          <Row
            label="Paid by"
            value={PAYMENT_LABEL[invoice.paymentMethod]}
          />
        )}
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "success" | "muted" | "gold";
}) {
  const valueClass =
    tone === "success"
      ? "text-success"
      : tone === "gold"
        ? "text-gold"
        : tone === "muted"
          ? "text-dim line-through"
          : "text-cream";

  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="min-w-0 truncate text-dim">{label}</span>
      <span className={`tabular shrink-0 ${valueClass}`}>{value}</span>
    </div>
  );
}
