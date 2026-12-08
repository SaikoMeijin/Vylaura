"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Clock, Receipt } from "lucide-react";
import { api } from "@/lib/api/client";
import { uuid } from "@/lib/uuid";
import { isApiError } from "@/lib/api/errors";
import { can, useMe } from "@/hooks/use-me";
import { useBranchScope, useScopedBranchId } from "@/lib/branch-scope";
import { useBasket } from "@/hooks/use-basket";
import { useQuote } from "@/hooks/use-quote";
import { useActiveStaff, useApplicableRules } from "@/hooks/use-catalog";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { formatMoney } from "@/lib/format";
import { CustomerPanel, type Selection } from "@/components/billing/customer-panel";
import { CatalogPanel } from "@/components/billing/catalog-panel";
import { BasketList } from "@/components/billing/basket-list";
import { BillSummary } from "@/components/billing/bill-summary";
import { BillSuccess } from "@/components/billing/bill-success";
import {
  resolveTender,
  splitShortfall,
  type SplitDraft,
} from "@/components/billing/payment-picker";
import type {
  Backdate,
  CreateInvoiceRequest,
  CreatedInvoice,
  PaymentMethod,
  Quote,
} from "@/types/billing";
import type { Gender } from "@/types/customer";

export default function BillingPage() {
  const { data: me } = useMe();
  const branchId = useScopedBranchId();
  const { isSuperOwner } = useBranchScope();
  const basket = useBasket();
  const staff = useActiveStaff();
  const rules = useApplicableRules();

  const [selection, setSelection] = useState<Selection | null>(null);
  const [manualGender, setManualGender] = useState<Gender | null>(null);
  const [removedIds, setRemovedIds] = useState<string[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  /* Non-null while the bill is being split across methods. */
  const [split, setSplit] = useState<SplitDraft | null>(null);
  /* Non-null while a MISSED bill is being entered for an earlier date. */
  const [backdate, setBackdate] = useState<Backdate | null>(null);
  const [priceChanged, setPriceChanged] = useState<Quote | null>(null);
  const [invoice, setInvoice] = useState<CreatedInvoice | null>(null);
  /*
   * Whether the bill summary sheet is showing. PHONE ONLY.
   *
   * On desktop the summary is a 22rem column pinned beside the basket and is
   * always in view. Stacked on a phone it lands below the catalogue and the
   * basket - hundreds of pixels down - so the receptionist scrolls to the
   * bottom to take payment on every single bill. The sticky bar and this
   * sheet put the total and the Generate button one thumb-tap away instead.
   *
   * Safe to unmount when closed: BillSummary, PaymentPicker and BackdateField
   * hold no state of their own. The payment method, the split draft and the
   * backdate all live on this page, so closing the sheet loses nothing.
   */
  const [summaryOpen, setSummaryOpen] = useState(false);

  /*
   * ONE idempotency key per bill attempt.
   *
   * Minted when the first item lands in the basket and reused for every retry,
   * including after a 422 price change. A fresh key per click would bill the
   * customer twice over flaky salon wifi - which is exactly the failure this
   * exists to prevent. It is cleared only when a new bill starts.
   */
  /*
   * Discounts are OPT-IN, not automatic.
   *
   * The server auto-applies every live rule, so the frontend starts each bill
   * with all of them in removedDiscountRuleIds and the receptionist applies
   * one deliberately. Membership discounts are unaffected - they carry no
   * ruleId and the server marks them non-removable, which is correct: a
   * customer who paid for a plan gets their discount either way.
   */
  const ruleIds = useMemo(
    () => (rules.data ?? []).map((r) => r.id),
    [rules.data],
  );
  const seededRules = useRef(false);

  useEffect(() => {
    if (seededRules.current || ruleIds.length === 0) return;
    setRemovedIds(ruleIds);
    seededRules.current = true;
  }, [ruleIds]);

  const idempotencyKey = useRef<string | null>(null);
  if (!basket.isEmpty && !idempotencyKey.current) {
    idempotencyKey.current = uuid();
  }

  const customerId =
    selection?.kind === "customer" ? selection.customer.id : null;

  /* A known customer filters the menu by their gender; an anonymous walk-in
     has none, so the receptionist picks one by hand. */
  const customerGender: Gender | null =
    selection?.kind === "customer" ? selection.customer.gender : null;

  /*
   * What the customer still has to spend, which is what decides whether a
   * basket line may offer a benefit tick at all.
   *
   * The server is the authority - it re-reads the counters and picks the
   * benefit itself. This only governs what the receptionist is offered.
   */
  const membership =
    selection?.kind === "customer" ? selection.customer.membership : null;

  const memberBenefitsLeft = useMemo(
    () =>
      membership
        ? {
            haircuts: membership.haircutsRemaining,
            standard: membership.standardPicksRemaining,
            premium: membership.premiumPicksRemaining,
          }
        : null,
    [membership],
  );

  /*
   * Why a membership cannot be added right now.
   *
   * A plan needs someone to belong to, only one goes on a bill, and nobody
   * holds two at once - the server refuses all three, so saying so up front
   * saves a round trip and a confusing error.
   */
  const membershipBlockedReason = useMemo(() => {
    if (!selection) return "Look the customer up first. A membership has to belong to someone.";
    if (selection.kind === "anonymous") {
      return "A walk-in cannot buy a membership. Add the customer to this bill first.";
    }
    if (membership) {
      return `${selection.customer.name} already has an active ${membership.planName} membership.`;
    }
    if (basket.entries.some((e) => e.type === "membership")) {
      return "One membership per bill. Tap another tier to swap it.";
    }
    return null;
  }, [selection, membership, basket.entries]);

  /*
   * Sent to the QUOTE as well as the bill.
   *
   * Discount rules are time-bound, so a bill dated last Tuesday afternoon is
   * priced against last Tuesday afternoon's rules. Quoting it at today's price
   * and saving it at that day's would come back "the price changed" on a bill
   * nobody had touched.
   */
  const quote = useQuote({
    customerId,
    items: basket.items,
    removedDiscountRuleIds: removedIds,
    backdate: backdate ?? undefined,
  });

  const generate = useMutation({
    mutationFn: (body: CreateInvoiceRequest) =>
      api.post<CreatedInvoice>("/billing/invoices", body, {
        idempotencyKey: idempotencyKey.current ?? undefined,
      }),
    onSuccess: (created) => {
      setInvoice(created);
      setPriceChanged(null);
    },
    onError: (err) => {
      /*
       * 422 means the server recomputed a different total - an off-peak
       * window closed mid-bill. It hands back the new quote in details.quote.
       * Show it and make the receptionist confirm; never silently re-submit
       * at a price the customer was not quoted.
       */
      if (isApiError(err) && err.code === "BUSINESS_RULE") {
        const next = (err.details as { quote?: Quote } | undefined)?.quote;
        if (next) setPriceChanged(next);
      }
    },
  });

  const submit = useCallback(
    (expectedTotal: string) => {
      /*
       * A split that only ended up using one method goes out as a plain
       * payment - under THAT method, not under whichever button was selected
       * before Split was chosen. The server would collapse it the same way.
       */
      const tender = split
        ? resolveTender(split, paymentMethod)
        : { paymentMethod };

      generate.mutate({
        customerId,
        items: basket.items,
        removedDiscountRuleIds: removedIds,
        ...tender,
        // Passed through verbatim from the quote - never reformatted.
        expectedTotal,
        branchId,
        ...(backdate ? { backdate } : {}),
      });
    },
    [
      customerId,
      basket.items,
      removedIds,
      paymentMethod,
      split,
      backdate,
      branchId,
      generate,
    ],
  );

  const reset = useCallback(() => {
    basket.clear();
    setSelection(null);
    setManualGender(null);
    setRemovedIds(ruleIds);
    setPaymentMethod("cash");
    setSplit(null);
    /* Deliberately cleared. A run of missed bills is entered one at a time,
       and a date left set is how the NEXT bill silently lands last week. */
    setBackdate(null);
    setPriceChanged(null);
    setInvoice(null);
    /* Otherwise the next bill opens with the summary sheet already up, over
       an empty basket. */
    setSummaryOpen(false);
    generate.reset();
    idempotencyKey.current = null;
  }, [basket, generate, ruleIds]);

  const blockedReason = useMemo(() => {
    // A Super Owner has no branch on their token, and every pricing endpoint
    // refuses without one.
    if (isSuperOwner && !branchId) return "Choose a working branch first.";
    if (basket.isEmpty) return "Add a service or product first.";
    if (basket.incomplete.length > 0) {
      return `${basket.incomplete.length} line${
        basket.incomplete.length === 1 ? " needs" : "s need"
      } staff or a price before you can bill.`;
    }
    /* The server refuses a split that does not add up, and it is right to -
       but the receptionist should never have to discover that by pressing
       the button. */
    if (split && quote.data) {
      const gap = splitShortfall(split, quote.data.total);
      if (gap !== 0) return "The payment split does not add up to the total.";
    }
    return null;
  }, [
    basket.isEmpty,
    basket.incomplete.length,
    isSuperOwner,
    branchId,
    split,
    quote.data,
  ]);

  if (invoice) {
    return (
      <div className="mx-auto max-w-md px-6 py-10">
        <BillSuccess invoice={invoice} onNewBill={reset} />
      </div>
    );
  }

  const summary = (
    <BillSummary
      quote={quote.data}
      isStale={quote.isStale}
      quoteError={quote.error}
      canRemoveDiscounts={can(me, "billing.discount")}
      onRemoveDiscount={(id) =>
        setRemovedIds((prev) => [...new Set([...prev, id])])
      }
      onRestoreDiscount={(id) =>
        setRemovedIds(ruleIds.filter((ruleId) => ruleId !== id))
      }
      paymentMethod={paymentMethod}
      onPaymentMethodChange={setPaymentMethod}
      split={split}
      onSplitChange={setSplit}
      backdate={backdate}
      onBackdateChange={setBackdate}
      canBackdate={can(me, "billing.discount")}
      onGenerate={() => quote.data && submit(quote.data.total)}
      isGenerating={generate.isPending}
      generateError={priceChanged ? null : generate.error}
      priceChanged={priceChanged}
      onAcceptNewPrice={() => priceChanged && submit(priceChanged.total)}
      blockedReason={blockedReason}
    />
  );

  return (
    /* The extra bottom padding on a phone clears BOTH fixed bars: the pay bar
       and the nav bar beneath it. Without it the last basket line is
       unreachable. */
    <div className="px-5 pb-[8.5rem] py-6 md:px-8 md:pb-6">
      <PageHeader
        title="New Bill"
        subtitle={
          me?.branch ? `${me.branch.name} · ${me.branch.code}` : undefined
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-5">
          <CustomerPanel
            selection={selection}
            onSelect={setSelection}
            onClear={() => {
              setSelection(null);
              setManualGender(null);
            }}
          />

          {/* Live rules, so the receptionist can tell a customer what is
              coming off before anything is in the basket. */}
          {(rules.data?.length ?? 0) > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gold/30 bg-gold-wash px-4 py-2.5 text-sm">
              <Clock className="h-4 w-4 text-gold" aria-hidden="true" />
              <span className="text-cream">
                Available now:{" "}
                {rules.data!.map((r) => `${r.name} (${r.percentOff}%)`).join(", ")}
                . Apply it from the bill summary if you want to give it.
              </span>
            </div>
          )}

          <CatalogPanel
            customerGender={customerGender}
            manualGender={manualGender}
            onGenderChange={setManualGender}
            onAddService={basket.addService}
            onAddCombo={basket.addCombo}
            onAddProduct={basket.addProduct}
            onAddMembership={basket.addMembership}
            membershipBlocked={Boolean(membershipBlockedReason)}
            membershipBlockedReason={membershipBlockedReason ?? undefined}
          />

          <BasketList
            entries={basket.entries}
            staff={staff.data ?? []}
            quote={quote.data}
            memberBenefitsLeft={memberBenefitsLeft}
            onPatch={basket.patch}
            onDuplicate={basket.duplicate}
            onRemove={basket.remove}
          />
        </div>

        {/* Desktop keeps the summary as a pinned column. The phone gets the
            same component inside the sheet below. */}
        <div className="hidden min-w-0 md:block">{summary}</div>
      </div>

      {/*
        * PHONE: the pay bar.
        *
        * Sits directly above the nav bar and carries the running total, so
        * the figure a customer is being quoted is on screen at every point in
        * the bill instead of hundreds of pixels down the page. Only appears
        * once there is something to pay for.
        */}
      {!basket.isEmpty && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] z-30 flex items-center gap-3 border-t border-line-soft bg-bg px-4 py-2.5 md:hidden">
          <div className="min-w-0 flex-1">
            <p className="text-[0.65rem] font-semibold tracking-wider text-gold/70 uppercase">
              Total
            </p>
            <p className="tabular truncate text-lg font-semibold text-cream">
              {quote.data ? formatMoney(quote.data.total) : "—"}
            </p>
          </div>
          <Button
            variant="primary"
            size="md"
            onClick={() => setSummaryOpen(true)}
            className="shrink-0"
          >
            <Receipt className="h-4 w-4" aria-hidden="true" />
            Review &amp; pay
          </Button>
        </div>
      )}

      {summaryOpen && (
        /* maxHeight is generous because the summary is the discount list, the
           payment picker and the backdate field together - a short sheet
           would scroll them in a letterbox. */
        <Sheet
          title="Bill summary"
          onClose={() => setSummaryOpen(false)}
          maxHeight="92dvh"
        >
          {summary}
        </Sheet>
      )}
    </div>
  );
}
