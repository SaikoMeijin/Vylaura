"use client";

import { useQuery } from "@tanstack/react-query";
import { api, type Paginated } from "@/lib/api/client";
import type {
  Customer,
  CustomerCategory,
  CustomerDetail,
  CustomerStats,
} from "@/types/customer";

export type CustomerFilters = {
  page: number;
  pageSize: number;
  search?: string;
  category?: CustomerCategory;
  /** Independent of category. A lapsed regular is regular + false. */
  isActive?: boolean;
  /**
   * Membership standing - a THIRD independent axis. Someone can be a Regular,
   * lapsed, and a past member all at once, and each answers a different
   * question about them.
   */
  membership?: "member" | "past_member";
};

export function useCustomers(filters: CustomerFilters) {
  return useQuery({
    queryKey: ["customers", filters],
    queryFn: () =>
      api.getList<Customer>("/customers", {
        page: filters.page,
        pageSize: filters.pageSize,
        search: filters.search,
        category: filters.category,
        // Must go over the wire as the strings "true"/"false" - the backend
        // parses z.enum(["true","false"]) rather than a boolean.
        isActive:
          filters.isActive === undefined ? undefined : String(filters.isActive),
        membership: filters.membership,
      }),
    placeholderData: (previous: Paginated<Customer> | undefined) => previous,
  });
}

export function useCustomerStats() {
  return useQuery({
    queryKey: ["customers", "stats"],
    queryFn: () => api.get<CustomerStats>("/customers/stats"),
    staleTime: 60_000,
  });
}

export function useCustomer(id: string) {
  return useQuery({
    queryKey: ["customer", id],
    queryFn: () => api.get<CustomerDetail>(`/customers/${id}`),
    enabled: Boolean(id),
  });
}
