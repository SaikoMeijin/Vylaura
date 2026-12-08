"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { useScopedBranchId } from "@/lib/branch-scope";
import type { InviteInput, TeamMember } from "@/types/user";

/** All Owner+. An Owner sees only their own branch's people. */
export function useTeam() {
  const branchId = useScopedBranchId();

  return useQuery({
    queryKey: ["users", branchId],
    queryFn: () => api.get<TeamMember[]>("/users", { branchId }),
  });
}

export function useInviteUser() {
  const queryClient = useQueryClient();
  const branchId = useScopedBranchId();

  return useMutation({
    mutationFn: (input: InviteInput) =>
      api.post<TeamMember>("/users", {
        ...input,
        // A Super Owner must say which branch; owners are pinned by the token.
        branchId: input.branchId ?? branchId ?? undefined,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      queryClient.invalidateQueries({ queryKey: ["staff"] });
    },
  });
}

/** Revokes access. The row is kept so historical invoices still resolve. */
export function useRevokeUser() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api.del<{ id: string }>(`/users/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
    },
  });
}

export function useUpdateUser() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      /* `email` is the Google address they sign in with, not a contact field. */
      patch: {
        name?: string;
        email?: string;
        phone?: string | null;
        isActive?: boolean;
        /**
         * Promoting or demoting somebody.
         *
         * super_owner is absent by design - there is no path through the API
         * to mint one. The server re-checks against the CALLER's role, so an
         * Owner sending "owner" is refused rather than trusted.
         */
        role?: "owner" | "receptionist" | "staff";
      };
    }) => api.patch<TeamMember>(`/users/${id}`, patch),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
    },
  });
}
