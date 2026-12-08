"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { useScopedBranchId } from "@/lib/branch-scope";
import type { LeaderboardRow, Staff, StaffServices } from "@/types/staff";

/**
 * GET /staff is Owner+. Everyone else uses /staff/active for the selector.
 *
 * The year and month decide which month's revenue and commission each row
 * carries. They are always sent explicitly, for the same reason the
 * leaderboard sends them: relying on a server-side default is a habit that
 * broke once already (B2), and here it would mean paying out on the wrong
 * month.
 */
export function useStaffRoster(
  includeInactive: boolean,
  year: number,
  month: number,
) {
  const branchId = useScopedBranchId();

  return useQuery({
    queryKey: ["staff", "roster", includeInactive, year, month, branchId],
    queryFn: () =>
      api.get<Staff[]>("/staff", {
        includeInactive: includeInactive ? "true" : undefined,
        year,
        month,
        branchId,
      }),
  });
}

export type StaffInput = {
  name: string;
  phone?: string | null;
  commissionRate?: string;
  /** Super Owner only - creating staff needs a concrete branch. */
  branchId?: string;
};

export function useSaveStaff() {
  const queryClient = useQueryClient();

  const branchId = useScopedBranchId();

  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: StaffInput }) =>
      id
        ? api.patch<Staff>(`/staff/${id}`, input)
        : api.post<Staff>("/staff", { ...input, branchId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["staff"] });
    },
  });
}

export function useDeleteStaff() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<{ id: string }>(`/staff/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["staff"] });
    },
  });
}

/**
 * Ranked on service revenue + product sales combined.
 *
 * A Staff user gets back only their own row - the server filters it, so the
 * page has to read correctly with a single entry rather than assuming a board.
 *
 * The year and month are always sent explicitly. The backend's defaults are
 * evaluated once at module load, so a server left running across a month
 * boundary would answer for the wrong month (filed as B2).
 */
export function useLeaderboard(year: number, month: number) {
  const branchId = useScopedBranchId();

  return useQuery({
    queryKey: ["staff", "leaderboard", year, month, branchId],
    queryFn: () =>
      api.get<LeaderboardRow[]>("/staff/leaderboard", {
        year,
        month,
        branchId,
      }),
  });
}

/**
 * Every service one staff member has performed, with counts and revenue.
 *
 * ALL TIME when `period` is null, which is what the panel opens on - the
 * roster row beside it already answers the monthly question, and "what has
 * this person done" is not a question about one month.
 *
 * `enabled` is what keeps this from firing for the whole roster: the query
 * only runs for the person whose row is actually open.
 */
export function useStaffServices(
  staffId: string | null,
  period: { year: number; month: number } | null,
  /**
   * A single day, YYYY-MM-DD. Takes precedence over the month on the server,
   * so a picker can narrow from month to day without clearing the month
   * first - which is the natural way somebody uses these two controls.
   */
  date?: string | null,
) {
  const branchId = useScopedBranchId();

  return useQuery({
    queryKey: ["staff", "services", staffId, period, date, branchId],
    queryFn: () =>
      api.get<StaffServices>(`/staff/${staffId}/services`, {
        year: date ? undefined : period?.year,
        month: date ? undefined : period?.month,
        date: date || undefined,
        branchId,
      }),
    enabled: Boolean(staffId),
  });
}
