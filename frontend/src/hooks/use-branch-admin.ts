"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { BranchRecord, BranchSettings } from "@/types/branch";

export type BranchPatch = {
  name?: string;
  address?: string | null;
  phone?: string | null;
  googleReviewUrl?: string | null;
  /** `accounts/{a}/locations/{l}`, chosen from useGoogleLocations - never typed. */
  googleLocationId?: string | null;
  /** Merged server-side, so sending only the goal keeps the hours intact. */
  settings?: Partial<BranchSettings>;
};

/**
 * An Owner may change their own branch; only a Super Owner may touch another.
 * The server checks both, and returns WRONG_BRANCH rather than silently
 * ignoring the id.
 */
export function useUpdateBranch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: BranchPatch }) =>
      api.patch<BranchRecord>(`/branches/${id}`, patch),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["branches"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

export type NewBranch = {
  /** Becomes the invoice-number prefix, e.g. MUM01-000123. Capitals and digits. */
  code: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  googleReviewUrl?: string | null;
};

/**
 * Every branch including archived ones. Super Owner only - the server ignores
 * `includeArchived` for anyone else rather than trusting the query string.
 */
export function useAllBranches(enabled: boolean) {
  return useQuery({
    queryKey: ["branches", "all"],
    queryFn: () =>
      api.get<BranchRecord[]>("/branches", { includeArchived: "true" }),
    enabled,
  });
}

/** Opening a branch is Super Owner only, and is audited server-side. */
export function useCreateBranch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: NewBranch) => api.post<BranchRecord>("/branches", input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["branches"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

/**
 * Archive or restore. There is no delete, deliberately: a branch carries every
 * invoice ever raised at that location, so the destructive operation does not
 * exist in the API at all.
 *
 * The server refuses to archive a branch that still has people assigned, or the
 * last active branch, and returns a sentence explaining which.
 */
export function useArchiveBranch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, archive }: { id: string; archive: boolean }) =>
      api.post<BranchRecord>(`/branches/${id}/${archive ? "archive" : "restore"}`, {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["branches"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      /* Archiving deactivates the branch's logins and staff in the same
         transaction, so both lists on screen are now stale. */
      queryClient.invalidateQueries({ queryKey: ["users"] });
      queryClient.invalidateQueries({ queryKey: ["staff"] });
    },
  });
}
