"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { useScopedBranchId } from "@/lib/branch-scope";
import type { DiscountRule, DiscountRuleType } from "@/types/catalog";

export function useDiscountRules() {
  const branchId = useScopedBranchId();

  return useQuery({
    queryKey: ["discount-rules", branchId],
    queryFn: () => api.get<DiscountRule[]>("/discount-rules", { branchId }),
  });
}

export type DiscountRuleInput = {
  type: DiscountRuleType;
  name: string;
  percentOff: string;
  /** 0 = Sunday .. 6 = Saturday. null means every day. */
  daysOfWeek: number[] | null;
  startTime: string | null;
  endTime: string | null;
  startsOn: string | null;
  endsOn: string | null;
  branchId?: string | null;
};

export function useSaveDiscountRule() {
  const queryClient = useQueryClient();
  const branchId = useScopedBranchId();

  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: DiscountRuleInput }) =>
      id
        ? // PATCH does not accept `type` - the rule kind is fixed once created.
          api.patch<DiscountRule>(`/discount-rules/${id}`, {
            name: input.name,
            percentOff: input.percentOff,
            daysOfWeek: input.daysOfWeek,
            startTime: input.startTime,
            endTime: input.endTime,
            startsOn: input.startsOn,
            endsOn: input.endsOn,
          })
        : api.post<DiscountRule>("/discount-rules", {
            ...input,
            branchId: input.branchId ?? branchId ?? null,
          }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["discount-rules"] });
    },
  });
}

export function useDeleteDiscountRule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) =>
      api.del<{ id: string }>(`/discount-rules/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["discount-rules"] });
    },
  });
}
