"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { useScopedBranchId } from "@/lib/branch-scope";
import type {
  Combo,
  Service,
  ServiceCategory,
  ServiceGender,
} from "@/types/catalog";

/**
 * Catalogue management. Every mutation here is Owner+ on the server; the UI
 * hides the controls using service.manage, but the server is what enforces it.
 *
 * Deletes are SOFT. A removed service still appears on old invoices, so a
 * missing item in this list never means the historical data is broken.
 */

export function useCategories() {
  return useQuery({
    queryKey: ["service-categories"],
    queryFn: () => api.get<ServiceCategory[]>("/service-categories"),
    staleTime: 5 * 60_000,
  });
}

/**
 * Creates a category, for the inline "New category" option in the service
 * dialog.
 *
 * This existed on the server from the start and had no caller. A brand-new
 * franchise is seeded with NO categories, and a service cannot be saved
 * without one - so an owner who had not imported a menu was locked out of
 * their own Services page with an empty dropdown and nothing to click. That
 * is the deadlock this closes.
 *
 * Invalidates the categories query directly rather than the whole catalogue:
 * the dialog stays open and re-reads the list to select what it just made.
 */
export function useCreateCategory() {
  const queryClient = useQueryClient();

  return useMutation({
    // The created row, NOT a list row: POST returns the category itself, which
    // carries no serviceCount. Typing it as ServiceCategory would promise a
    // field the server does not send.
    mutationFn: (name: string) =>
      api.post<Omit<ServiceCategory, "serviceCount">>("/service-categories", {
        name,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["service-categories"] });
    },
  });
}

/** Includes inactive rows - this is the management view, not the billing menu. */
export function useAllServices(search?: string) {
  const branchId = useScopedBranchId();

  return useQuery({
    queryKey: ["services", "manage", search, branchId],
    queryFn: () =>
      api.get<Service[]>("/services", {
        includeInactive: "true",
        search: search || undefined,
        branchId,
      }),
  });
}

export function useAllCombos(search?: string) {
  const branchId = useScopedBranchId();

  return useQuery({
    /* `search` belongs in the key, or switching terms serves the previous
       result from cache and the list appears not to react. */
    queryKey: ["combos", "manage", search, branchId],
    queryFn: () =>
      api.get<Combo[]>("/combos", {
        includeInactive: "true",
        search: search || undefined,
        branchId,
      }),
  });
}

export type ServiceInput = {
  categoryId: string;
  name: string;
  gender: ServiceGender;
  price: string;
  /** "0.00" for none. See Service.discountPercent. */
  discountPercent: string;
  isPriceVariable: boolean;
  /** Which membership benefit may be spent on this service. */
  isBasicHaircut: boolean;
  inStandardPool: boolean;
  inPremiumPool: boolean;
};

export type ComboInput = {
  name: string;
  gender: ServiceGender;
  comboPrice: string;
  services: { serviceId: string; quantity: number }[];
};

function useCatalogInvalidation() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["services"] });
    queryClient.invalidateQueries({ queryKey: ["combos"] });
    queryClient.invalidateQueries({ queryKey: ["service-categories"] });
  };
}

export function useSaveService() {
  const invalidate = useCatalogInvalidation();

  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: ServiceInput }) =>
      id
        ? api.patch<Service>(`/services/${id}`, input)
        : api.post<Service>("/services", input),
    onSuccess: invalidate,
  });
}

export function useDeleteService() {
  const invalidate = useCatalogInvalidation();
  return useMutation({
    mutationFn: (id: string) => api.del<{ id: string }>(`/services/${id}`),
    onSuccess: invalidate,
  });
}

export function useSaveCombo() {
  const invalidate = useCatalogInvalidation();

  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: ComboInput }) =>
      id
        ? api.patch<Combo>(`/combos/${id}`, input)
        : api.post<Combo>("/combos", input),
    onSuccess: invalidate,
  });
}

export function useDeleteCombo() {
  const invalidate = useCatalogInvalidation();
  return useMutation({
    mutationFn: (id: string) => api.del<{ id: string }>(`/combos/${id}`),
    onSuccess: invalidate,
  });
}
