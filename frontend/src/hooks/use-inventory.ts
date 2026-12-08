"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { useBranchScope, useScopedBranchId } from "@/lib/branch-scope";
import type { Product } from "@/types/inventory";

/**
 * The whole /inventory router is Owner+ (requireOwner), and every endpoint
 * needs a concrete branch because stock is tracked per branch - it throws
 * "Choose a branch - stock is tracked per branch." without one.
 */
function useInventoryScope() {
  const branchId = useScopedBranchId();
  const { isSuperOwner } = useBranchScope();
  return { branchId, ready: !isSuperOwner || Boolean(branchId) };
}

export type InventoryTransaction = {
  id: string;
  type: "purchase" | "sale";
  quantity: number;
  unitCost: string | null;
  referenceId: string | null;
  notes: string | null;
  createdAt: string;
  productName: string;
};

export type InventorySummary = {
  lowStockCount: number;
  stockValueAtCost: string;
};

export type SalesReportRow = {
  productId: string;
  name: string;
  brand: string | null;
  unitsSold: number;
  revenue: string;
  currentStock: number;
};

export type SalesReport = {
  period: { year: number; month: number };
  sold: SalesReportRow[];
  /** Kept deliberately - products with zero sales ARE the report. */
  neverSold: SalesReportRow[];
};

export function useInventoryProducts(filters: {
  search?: string;
  lowStockOnly?: boolean;
  includeInactive?: boolean;
}) {
  const { branchId, ready } = useInventoryScope();

  return useQuery({
    queryKey: ["inventory", "products", filters, branchId],
    queryFn: () =>
      api.get<Product[]>("/inventory/products", {
        search: filters.search || undefined,
        lowStockOnly: filters.lowStockOnly ? "true" : undefined,
        includeInactive: filters.includeInactive ? "true" : undefined,
        branchId,
      }),
    enabled: ready,
  });
}

export function useInventorySummary() {
  const { branchId, ready } = useInventoryScope();

  return useQuery({
    queryKey: ["inventory", "summary", branchId],
    queryFn: () => api.get<InventorySummary>("/inventory/summary", { branchId }),
    enabled: ready,
  });
}

export function useInventoryTransactions(productId?: string) {
  const { branchId, ready } = useInventoryScope();

  return useQuery({
    queryKey: ["inventory", "transactions", productId, branchId],
    queryFn: () =>
      api.get<InventoryTransaction[]>("/inventory/transactions", {
        productId,
        branchId,
      }),
    enabled: ready,
  });
}

export function useInventoryReport(year: number, month: number) {
  const { branchId, ready } = useInventoryScope();

  return useQuery({
    queryKey: ["inventory", "report", year, month, branchId],
    queryFn: () =>
      api.get<SalesReport>("/inventory/report", { year, month, branchId }),
    enabled: ready,
  });
}

export type ProductInput = {
  name: string;
  brand?: string | null;
  category?: string | null;
  sku?: string | null;
  costPrice: string;
  sellingPrice: string;
  mrp?: string | null;
};

function useInventoryInvalidation() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ["inventory"] });
}

export function useSaveProduct() {
  const invalidate = useInventoryInvalidation();

  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: ProductInput }) =>
      id
        ? api.patch<Product>(`/inventory/products/${id}`, input)
        : api.post<Product>("/inventory/products", input),
    onSuccess: invalidate,
  });
}

export function useDeleteProduct() {
  const invalidate = useInventoryInvalidation();
  return useMutation({
    mutationFn: (id: string) =>
      api.del<{ id: string }>(`/inventory/products/${id}`),
    onSuccess: invalidate,
  });
}

/** Stock IN only. Stock goes OUT through billing, never through here. */
export function useRecordPurchase() {
  const invalidate = useInventoryInvalidation();
  const branchId = useScopedBranchId();

  return useMutation({
    mutationFn: (input: {
      productId: string;
      quantity: number;
      unitCost?: string | null;
      notes?: string | null;
    }) =>
      api.post<{ productId: string; currentStock: number }>(
        "/inventory/purchases",
        { ...input, branchId },
      ),
    onSuccess: invalidate,
  });
}

export function useSetMinStock() {
  const invalidate = useInventoryInvalidation();
  const branchId = useScopedBranchId();

  return useMutation({
    mutationFn: (input: { productId: string; minStockLevel: number }) =>
      api.post<{ productId: string; minStockLevel: number }>(
        "/inventory/min-stock",
        { ...input, branchId },
      ),
    onSuccess: invalidate,
  });
}
