"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Paginated } from "@/lib/api/client";
import { useScopedBranchId } from "@/lib/branch-scope";
import type {
  ReplyStatus,
  Review,
  ReviewStats,
  ReviewStatus,
} from "@/types/engagement";

/**
 * Reviews are Owner+. Google Business Profile needs a restricted scope that
 * may not be granted yet, so the page always checks status first and says so
 * rather than showing an empty list that looks broken.
 */
export function useReviewStatus() {
  return useQuery({
    queryKey: ["reviews", "status"],
    queryFn: () => api.get<ReviewStatus>("/reviews/status"),
    staleTime: 5 * 60_000,
  });
}

export function useReviews(replyStatus?: ReplyStatus) {
  const branchId = useScopedBranchId();

  return useQuery({
    queryKey: ["reviews", replyStatus, branchId],
    queryFn: () =>
      api.getList<Review>("/reviews", {
        replyStatus,
        branchId,
        pageSize: 50,
      }),
    placeholderData: (previous: Paginated<Review> | undefined) => previous,
  });
}

export function useReviewStats() {
  const branchId = useScopedBranchId();

  return useQuery({
    queryKey: ["reviews", "stats", branchId],
    queryFn: () => api.get<ReviewStats>("/reviews/stats", { branchId }),
  });
}

/** Publishes the draft, or an edited version, to Google. */
export function useApproveReply() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, reply }: { id: string; reply?: string }) =>
      api.post<Review>(`/reviews/${id}/approve`, reply ? { reply } : {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["reviews"] });
    },
  });
}

export function useSkipReply() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api.post<Review>(`/reviews/${id}/skip`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["reviews"] });
    },
  });
}
