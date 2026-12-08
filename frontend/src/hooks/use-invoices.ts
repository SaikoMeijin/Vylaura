"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Paginated } from "@/lib/api/client";
import { useScopedBranchId } from "@/lib/branch-scope";
import type {
  InvoiceDetail,
  InvoiceListItem,
  PaymentMethod,
} from "@/types/billing";

export type InvoiceFilters = {
  page: number;
  pageSize: number;
  /** Matches invoice number, customer name, or customer phone. */
  search?: string;
  /** Bills this person WORKED ON - not the ones they rang up. */
  staffId?: string;
  from?: string;
  to?: string;
  paymentMethod?: PaymentMethod;
  status?: "completed" | "voided";
};
export function useInvoices(filters: InvoiceFilters) {
  const branchId = useScopedBranchId();

  return useQuery({
    queryKey: ["invoices", filters, branchId],
    queryFn: () =>
      api.getList<InvoiceListItem>("/billing/invoices", {
        page: filters.page,
        pageSize: filters.pageSize,
        search: filters.search,
        staffId: filters.staffId,
        from: filters.from,
        to: filters.to,
        paymentMethod: filters.paymentMethod,
        status: filters.status,
        branchId,
      }),
    placeholderData: (previous: Paginated<InvoiceListItem> | undefined) =>
      previous,
  });
}

/** Fetched only when a row is expanded - the list already has the summary. */
export function useInvoiceDetail(id: string | null) {
  return useQuery({
    queryKey: ["invoice", id],
    queryFn: () => api.get<InvoiceDetail>(`/billing/invoices/${id}`),
    enabled: Boolean(id),
    staleTime: 5 * 60_000,
  });
}

/**
 * Owner+ only. Voiding reverses stock, customer counters and staff
 * performance - the invoice stays in the register, clearly marked.
 */
export function useVoidInvoice() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api.post<{ id: string }>(`/billing/invoices/${id}/void`, { reason }),
    onSuccess: (_data, { id }) => {
      queryClient.invalidateQueries({ queryKey: ["invoices"] });
      queryClient.invalidateQueries({ queryKey: ["invoice", id] });
    },
  });
}
