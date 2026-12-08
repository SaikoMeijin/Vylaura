"use client";

import { useCallback, useMemo, useState } from "react";
import type { Combo, Service } from "@/types/catalog";
import type { SellableProduct } from "@/types/inventory";
import type { MembershipPlan } from "@/types/membership";
import type { BasketItem } from "@/types/billing";

/**
 * The basket the receptionist edits.
 *
 * This is deliberately NOT the quote's `lines`. The server expands a combo
 * into one line per member service, so rendering the quote directly would show
 * a "Groom Package" as three rows that cannot be removed together. The basket
 * below stays the editable truth; the quote is only ever money to display.
 */
export type BasketEntry =
  | {
      key: string;
      type: "service";
      service: Service;
      quantity: number;
      staffId: string | null;
      /** Only set for isPriceVariable services. */
      unitPrice: string;
      /**
       * Spend a membership benefit on this line. Off by default - a benefit is
       * the customer's to spend when they choose, not something the till
       * consumes on their behalf.
       */
      useBenefit: boolean;
      /**
       * A tip for this line's stylist. ALWAYS "0" until somebody types
       * otherwise - a tip is never assumed, and never carried over from the
       * last bill.
       */
      tip: string;
    }
  | {
      key: string;
      type: "combo";
      combo: Combo;
      quantity: number;
      staffId: string | null;
      tip: string;
    }
  | {
      key: string;
      type: "product";
      product: SellableProduct;
      quantity: number;
    }
  | {
      /**
       * A plan being sold. Always 1 in practice - adding a second tier
       * replaces the first - but typed as a number so the entry union stays
       * assignable. The wire format pins it to the literal 1.
       */
      key: string;
      type: "membership";
      plan: MembershipPlan;
      quantity: number;
    };

let counter = 0;
const nextKey = () => `e${++counter}`;

/**
 * The tip, as the wire wants it - or nothing at all.
 *
 * A tip box the receptionist never touched must send NOTHING, not "0". The
 * field is what an empty or half-typed box ("", ".") reduces to, and sending
 * one of those would fail the server's money-string check and refuse a
 * perfectly ordinary untipped bill.
 */
function tipField(tip: string): { tipAmount?: string } {
  const amount = Number(tip);
  if (!Number.isFinite(amount) || amount <= 0) return {};
  return { tipAmount: amount.toFixed(2) };
}

export function useBasket() {
  const [entries, setEntries] = useState<BasketEntry[]>([]);

  /**
   * Adding something already on the bill bumps its quantity instead of
   * stacking a second identical row.
   *
   * The match requires the same STAFF as well as the same item, which is what
   * keeps the genuine case working: two barbers each doing a haircut are two
   * lines, because commission is per line. A fresh add always has staffId
   * null, so tapping a service three times gives one line at quantity 3; once
   * a stylist is assigned to it, tapping again starts a new unassigned line
   * for someone else.
   */
  const addService = useCallback((service: Service) => {
    setEntries((prev) => {
      const existing = prev.find(
        (e) =>
          e.type === "service" &&
          e.service.id === service.id &&
          e.staffId === null,
      );
      if (existing) {
        return prev.map((e) =>
          e.key === existing.key ? { ...e, quantity: e.quantity + 1 } : e,
        );
      }
      return [
        ...prev,
        {
          key: nextKey(),
          type: "service",
          service,
          quantity: 1,
          staffId: null,
          // For a variable-price service `price` is the MINIMUM, and it is the
          // sensible starting value. The server rejects anything below it.
          unitPrice: service.isPriceVariable ? service.price : "",
          /*
           * Benefits apply BY DEFAULT, and the receptionist opts out.
           *
           * A member who has paid for two free haircuts expects the haircut in
           * front of them to be free without anyone remembering to tick a box -
           * and an unticked benefit is invisible, so the mistake is silent and
           * the customer only finds out at the till.
           *
           * Sending it on every service line is safe: the server grants a
           * benefit only where the service is actually in a pool and a credit
           * remains, so this is a request, not an instruction.
           */
          useBenefit: true,
          // Zero until asked for. See BasketEntry.tip.
          tip: "0",
        },
      ];
    });
  }, []);

  /**
   * One membership per bill, so adding a second REPLACES the first rather
   * than stacking. The server refuses two anyway; swapping is what the
   * receptionist actually meant when they tapped a different tier.
   */
  const addMembership = useCallback((plan: MembershipPlan) => {
    setEntries((prev) => [
      ...prev.filter((e) => e.type !== "membership"),
      { key: nextKey(), type: "membership", plan, quantity: 1 },
    ]);
  }, []);

  const addCombo = useCallback((combo: Combo) => {
    setEntries((prev) => {
      const existing = prev.find(
        (e) =>
          e.type === "combo" && e.combo.id === combo.id && e.staffId === null,
      );
      if (existing) {
        return prev.map((e) =>
          e.key === existing.key ? { ...e, quantity: e.quantity + 1 } : e,
        );
      }
      return [
        ...prev,
        { key: nextKey(), type: "combo", combo, quantity: 1, staffId: null, tip: "0" },
      ];
    });
  }, []);

  /** Products carry no staff, so they always merge. */
  const addProduct = useCallback((product: SellableProduct) => {
    setEntries((prev) => {
      const existing = prev.find(
        (e) => e.type === "product" && e.product.id === product.id,
      );
      if (existing) {
        return prev.map((e) =>
          e.key === existing.key ? { ...e, quantity: e.quantity + 1 } : e,
        );
      }
      return [
        ...prev,
        { key: nextKey(), type: "product", product, quantity: 1 },
      ];
    });
  }, []);

  const patch = useCallback((key: string, changes: Partial<BasketEntry>) => {
    setEntries((prev) =>
      prev.map((e) =>
        e.key === key ? ({ ...e, ...changes } as BasketEntry) : e,
      ),
    );
  }, []);

  /**
   * Copies a line as a fresh, unassigned one.
   *
   * Adding the same service twice merges into one line at quantity 2, which is
   * right when one stylist does both. When two different people each do it,
   * they have to be separate lines - commission and the leaderboard are both
   * per line - and this is how a receptionist says so explicitly.
   */
  const duplicate = useCallback((key: string) => {
    setEntries((prev) => {
      const source = prev.find((e) => e.key === key);
      if (!source) return prev;
      // A membership is never duplicated - one per bill.
      if (source.type === "membership") return prev;
      const copy: BasketEntry =
        source.type === "product"
          ? { ...source, key: nextKey(), quantity: 1 }
          : // A fresh line starts unassigned, unspent and UNTIPPED: the
            // benefit and the tip both belong to the line the receptionist
            // actually entered them on, not to a copy of it.
            { ...source, key: nextKey(), quantity: 1, staffId: null, tip: "0" };
      const at = prev.findIndex((e) => e.key === key);
      return [...prev.slice(0, at + 1), copy, ...prev.slice(at + 1)];
    });
  }, []);

  const remove = useCallback((key: string) => {
    setEntries((prev) => prev.filter((e) => e.key !== key));
  }, []);

  const clear = useCallback(() => setEntries([]), []);

  /**
   * Which entries are not yet ready to send. Every service and combo line
   * needs a staff member: the backend accepts null and then silently pays
   * nobody and drops the sale from the leaderboard, so this app refuses to
   * send it. A variable-price service also needs its amount typed in.
   */
  const incomplete = useMemo(
    () =>
      entries.filter((e) => {
        if (e.type === "product" || e.type === "membership") return false;
        if (!e.staffId) return true;
        return e.type === "service" && e.service.isPriceVariable && !e.unitPrice;
      }),
    [entries],
  );

  /** The wire format. Only valid to send when `incomplete` is empty. */
  const items = useMemo<BasketItem[]>(
    () =>
      entries.flatMap((e): BasketItem[] => {
        if (e.type === "product") {
          return [
            { type: "product", productId: e.product.id, quantity: e.quantity },
          ];
        }
        if (e.type === "membership") {
          return [{ type: "membership", planId: e.plan.id, quantity: 1 }];
        }
        if (!e.staffId) return [];

        if (e.type === "combo") {
          return [
            {
              type: "combo",
              comboId: e.combo.id,
              quantity: e.quantity,
              staffId: e.staffId,
              ...tipField(e.tip),
            },
          ];
        }
        return [
          {
            type: "service",
            serviceId: e.service.id,
            quantity: e.quantity,
            staffId: e.staffId,
            // Sending unitPrice on a fixed-price service is rejected, so it
            // goes only when the flag is actually set.
            ...(e.service.isPriceVariable ? { unitPrice: e.unitPrice } : {}),
            ...(e.useBenefit ? { useBenefit: true } : {}),
            ...tipField(e.tip),
          },
        ];
      }),
    [entries],
  );

  return {
    entries,
    items,
    incomplete,
    isEmpty: entries.length === 0,
    addService,
    addCombo,
    addProduct,
    addMembership,
    patch,
    duplicate,
    remove,
    clear,
  };
}
