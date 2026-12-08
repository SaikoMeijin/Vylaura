"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { useBranchScope, useScopedBranchId } from "@/lib/branch-scope";
import type { Backdate, BasketItem, Quote, QuoteRequest } from "@/types/billing";

/** Everything about the basket EXCEPT typed prices. */
function structureOf(
  items: BasketItem[],
  customerId: string | null,
  removed: string[],
) {
  return JSON.stringify([
    customerId,
    removed,
    items.map((i) =>
      i.type === "service"
        ? // useBenefit belongs in the STRUCTURE, not the debounced tail:
          // ticking a benefit is one deliberate action and must re-quote at
          // once, or the receptionist watches a stale total for 250ms while
          // telling the customer what they owe.
          ["s", i.serviceId, i.quantity, i.staffId, i.useBenefit ?? false]
        : i.type === "combo"
          ? ["c", i.comboId, i.quantity, i.staffId]
          : i.type === "membership"
            ? ["m", i.planId]
            : ["p", i.productId, i.quantity],
    ),
  ]);
}

/**
 * Prices the basket on the server, on every change.
 *
 * Nothing in this app computes a total. Discount stacking, combo allocation
 * and commission all live in the backend's pricing engine and are tested
 * there - a second implementation in the browser would drift, and the number
 * on screen has to be the number the customer is charged.
 *
 * DEBOUNCING IS SPLIT BY INTENT. Adding, removing, changing a quantity or
 * picking a stylist is one deliberate action, so it re-quotes immediately -
 * sitting on a timer there is what makes the counter feel sluggish. Only a
 * typed price is debounced, because that arrives one keystroke at a time.
 *
 * Race safety comes from the query key: the request body IS the key, so a
 * slow response for an older basket can never overwrite a newer one.
 * keepPreviousData holds the last total on screen while the next one loads,
 * rather than blanking the panel mid-edit.
 */
export function useQuote(args: {
  customerId: string | null;
  items: BasketItem[];
  removedDiscountRuleIds: string[];
  /**
   * Set when a MISSED bill is being entered. Sent to the quote as well as the
   * invoice: discount rules are time-bound, so a bill dated last Tuesday has
   * to be priced against last Tuesday's rules. Quoting it at today's price and
   * saving it at that day's would fail as "the price changed" on a bill
   * nobody had touched.
   */
  backdate?: Backdate;
}) {
  const branchId = useScopedBranchId();
  const { isSuperOwner } = useBranchScope();

  const payload = useMemo<QuoteRequest>(
    () => ({
      customerId: args.customerId,
      items: args.items,
      removedDiscountRuleIds: args.removedDiscountRuleIds,
      branchId,
      backdate: args.backdate,
    }),
    [
      args.customerId,
      args.items,
      args.removedDiscountRuleIds,
      args.backdate,
      branchId,
    ],
  );

  /* The date is part of the STRUCTURE, not the debounced tail - changing it
     can change which discounts are live, and that must re-price at once. */
  const structure = useMemo(
    () =>
      structureOf(args.items, args.customerId, args.removedDiscountRuleIds) +
      (branchId ?? "") +
      (args.backdate ? `${args.backdate.date}T${args.backdate.time}` : ""),
    [args.items, args.customerId, args.removedDiscountRuleIds, args.backdate, branchId],
  );

  const [applied, setApplied] = useState<QuoteRequest>(payload);
  const lastStructure = useRef(structure);

  useEffect(() => {
    if (structure !== lastStructure.current) {
      lastStructure.current = structure;
      setApplied(payload);
      return;
    }
    // Same structure, so only a typed price moved. Let them finish typing.
    const timer = setTimeout(() => setApplied(payload), 250);
    return () => clearTimeout(timer);
  }, [payload, structure]);

  const query = useQuery({
    queryKey: ["quote", applied],
    queryFn: ({ signal }) =>
      api.post<Quote>("/billing/quote", applied, { signal }),
    // Without a branch the server refuses to price anything, so a Super Owner
    // mid-selection does not fire a request that can only fail.
    enabled: applied.items.length > 0 && (!isSuperOwner || Boolean(branchId)),
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 0,
  });

  /*
   * An empty basket has no total, not the LAST total.
   *
   * keepPreviousData is what stops the panel blanking mid-edit, but it also
   * held the finished bill on screen after "New bill" cleared the basket - the
   * receptionist saw the previous customer's figure sitting under an empty
   * bill until they added the first item.
   */
  const isEmpty = args.items.length === 0;

  return {
    ...query,
    data: isEmpty ? undefined : query.data,
    /** True while the displayed total belongs to an older basket. */
    isStale:
      !isEmpty &&
      (query.isFetching || JSON.stringify(applied) !== JSON.stringify(payload)),
  };
}
