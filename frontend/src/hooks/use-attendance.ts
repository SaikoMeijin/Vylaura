"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { useScopedBranchId } from "@/lib/branch-scope";
import type {
  AttendanceHistory,
  AttendanceSheet,
  MarkAttendanceInput,
} from "@/types/attendance";

/**
 * The day's sheet. Owner and Receptionist only - the server refuses Staff,
 * because nobody signs in their own attendance.
 *
 * The date is always sent explicitly rather than relying on a server default.
 * A browser left open across midnight would otherwise keep marking against
 * yesterday, and nothing on screen would look wrong.
 */
export function useAttendanceSheet(date: string) {
  const branchId = useScopedBranchId();

  return useQuery({
    queryKey: ["attendance", date, branchId],
    queryFn: () => api.get<AttendanceSheet>("/attendance", { date, branchId }),
    // Short, because two people at one desk may be marking at once.
    staleTime: 15_000,
  });
}

export function useMarkAttendance() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: MarkAttendanceInput) =>
      api.post<unknown>("/attendance", input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["attendance"] });
    },
  });
}

/** Undoes a mark, so the person reads as unmarked rather than absent. */
export function useClearAttendance() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ staffId, date }: { staffId: string; date: string }) =>
      api.del<unknown>(`/attendance/${staffId}?date=${date}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["attendance"] });
    },
  });
}

/** One person's history over a range. Owner+. */
export function useAttendanceHistory(
  staffId: string | null,
  from: string,
  to: string,
) {
  return useQuery({
    queryKey: ["attendance", "history", staffId, from, to],
    queryFn: () =>
      api.get<AttendanceHistory>(`/attendance/${staffId}`, { from, to }),
    enabled: Boolean(staffId),
  });
}
