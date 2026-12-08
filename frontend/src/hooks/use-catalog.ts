"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { useBranchScope, useScopedBranchId } from "@/lib/branch-scope";
import type { ApplicableRule, Combo, Service } from "@/types/catalog";
import type { Gender } from "@/types/customer";
import type { StaffOption } from "@/types/staff";
import type { SellableProduct } from "@/types/inventory";

/**
 * Passing the customer's gender returns their services plus everything
 * unisex, which cuts ~131 services down to about 43. With no gender it
 * returns the lot - that is the anonymous walk-in case, where the receptionist
 * picks a filter manually.
 */
export function useServices(gender: Gender | null) {
  const branchId = useScopedBranchId();

  return useQuery({
    queryKey: ["services", gender, branchId],
    queryFn: () =>
      api.get<Service[]>("/services", {
        gender: gender ?? undefined,
        branchId,
      }),
    staleTime: 5 * 60_000,
  });
}

export function useCombos(gender: Gender | null) {
  const branchId = useScopedBranchId();

  return useQuery({
    queryKey: ["combos", gender, branchId],
    queryFn: () =>
      api.get<Combo[]>("/combos", { gender: gender ?? undefined, branchId }),
    staleTime: 5 * 60_000,
  });
}

/** Drives the "off-peak discount will apply" banner. */
export function useApplicableRules() {
  const branchId = useScopedBranchId();
  const { isSuperOwner } = useBranchScope();

  return useQuery({
    queryKey: ["discount-rules", "applicable", branchId],
    queryFn: () =>
      api.get<ApplicableRule[]>("/discount-rules/applicable", { branchId }),
    // The endpoint needs a concrete branch and 422s without one, so a Super
    // Owner who has not picked yet simply does not ask.
    enabled: !isSuperOwner || Boolean(branchId),
    staleTime: 60_000,
  });
}

/** The billing screen's staff selector: id and name only. */
export function useActiveStaff() {
  const branchId = useScopedBranchId();

  return useQuery({
    queryKey: ["staff", "active", branchId],
    queryFn: () => api.get<StaffOption[]>("/staff/active", { branchId }),
    staleTime: 5 * 60_000,
  });
}

/**
 * Products for the retail lines.
 *
 * Uses /inventory/sellable, which is open to everyone who bills - selling a
 * product at the counter is the receptionist's job. It deliberately carries no
 * cost price; the rest of /inventory stays Owner+ for the stock room.
 */
export function useSellableProducts() {
  const branchId = useScopedBranchId();
  const { isSuperOwner } = useBranchScope();

  return useQuery({
    queryKey: ["inventory", "sellable", branchId],
    queryFn: () =>
      api.get<SellableProduct[]>("/inventory/sellable", { branchId }),
    // Stock is per branch, so this endpoint also refuses without one.
    enabled: !isSuperOwner || Boolean(branchId),
    staleTime: 60_000,
  });
}
