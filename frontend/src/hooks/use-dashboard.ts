"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { useBranchScope, useScopedBranchId } from "@/lib/branch-scope";
import type {
  Footfall,
  OwnerDashboard,
  ReceptionistDashboard,
  SuperOwnerDashboard,
} from "@/types/dashboard";

/** Needs a concrete branch - it 422s without one. */
export function useOwnerDashboard() {
  const branchId = useScopedBranchId();
  const { isSuperOwner } = useBranchScope();

  return useQuery({
    queryKey: ["dashboard", "owner", branchId],
    queryFn: () => api.get<OwnerDashboard>("/dashboard/owner", { branchId }),
    enabled: !isSuperOwner || Boolean(branchId),
    staleTime: 60_000,
  });
}

/** Spans the whole franchise, so it deliberately ignores the branch switcher. */
export function useSuperOwnerDashboard() {
  return useQuery({
    queryKey: ["dashboard", "super-owner"],
    queryFn: () => api.get<SuperOwnerDashboard>("/dashboard/super-owner"),
    staleTime: 60_000,
  });
}

export function useReceptionistDashboard() {
  const branchId = useScopedBranchId();
  const { isSuperOwner } = useBranchScope();

  return useQuery({
    queryKey: ["dashboard", "receptionist", branchId],
    queryFn: () =>
      api.get<ReceptionistDashboard>("/dashboard/receptionist", { branchId }),
    enabled: !isSuperOwner || Boolean(branchId),
    staleTime: 30_000,
  });
}

/**
 * Footfall: how many people came in today, and the week or month behind it.
 *
 * Open to receptionists as well as owners, so it is safe on the Home screen
 * too - it carries counts, never money.
 */
export function useFootfall(period: "week" | "month") {
  const branchId = useScopedBranchId();

  return useQuery({
    queryKey: ["dashboard", "footfall", period, branchId],
    queryFn: () => api.get<Footfall>("/dashboard/footfall", { period, branchId }),
    staleTime: 60_000,
  });
}
