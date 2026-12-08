"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { useMe } from "@/hooks/use-me";
import type { BranchRecord } from "@/types/branch";

/**
 * Which branch the app is currently working in.
 *
 * Tenant scoping is normally implicit - the token pins an Owner, Receptionist
 * or Staff member to one branch and the server ignores anything else. A SUPER
 * OWNER has no branch on their token, so resolveBranchScope() returns null for
 * them, and every endpoint that needs a concrete branch refuses:
 * "Choose a branch before billing."
 *
 * So a Super Owner needs a working branch selected at all times, and it has to
 * ride along on every scoped request as ?branchId= (or in the body, for
 * billing). Everyone else sends nothing - passing someone else's branch is a
 * 403 WRONG_BRANCH, and passing their own is pointless.
 */

type BranchScope = {
  /** Send this to the API. null means "do not send branchId at all". */
  branchId: string | null;
  setBranchId: (id: string) => void;
  branches: BranchRecord[];
  /** The full record for the working branch, when it is known. */
  current: BranchRecord | null;
  isSuperOwner: boolean;
  /** True while a Super Owner has no branch chosen yet. */
  isChoosing: boolean;
};

const Context = createContext<BranchScope | null>(null);

const STORAGE_KEY = "vylaura.branchId";

export function BranchScopeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { data: me } = useMe();
  const isSuperOwner = me?.role === "super_owner";

  /* GET /branches is Owner+, so a receptionist or staff member would get a
     403. They never need it - their branch is fixed by the token. */
  const canListBranches = me?.role === "super_owner" || me?.role === "owner";

  const branchesQuery = useQuery({
    queryKey: ["branches"],
    queryFn: () => api.get<BranchRecord[]>("/branches"),
    enabled: canListBranches,
    staleTime: 5 * 60_000,
  });

  const branches = useMemo(() => branchesQuery.data ?? [], [branchesQuery.data]);

  const [selected, setSelected] = useState<string | null>(null);

  // Restore the last working branch, then fall back to the first one so a
  // Super Owner is never left in a state where billing simply refuses.
  useEffect(() => {
    if (!isSuperOwner || branches.length === 0 || selected) return;

    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      // Private mode, or site data blocked. Fall through to the default.
    }

    const valid = stored && branches.some((b) => b.id === stored);
    setSelected(valid ? stored : branches[0]!.id);
  }, [isSuperOwner, branches, selected]);

  const setBranchId = useCallback((id: string) => {
    setSelected(id);
    try {
      window.localStorage.setItem(STORAGE_KEY, id);
    } catch {
      // Not being able to remember the choice is not worth failing over.
    }
  }, []);

  const value = useMemo<BranchScope>(() => {
    const branchId = isSuperOwner ? selected : null;
    return {
      branchId,
      setBranchId,
      branches,
      current: branches.find((b) => b.id === branchId) ?? null,
      isSuperOwner: Boolean(isSuperOwner),
      isChoosing: Boolean(isSuperOwner) && !selected,
    };
  }, [isSuperOwner, selected, branches, setBranchId]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useBranchScope(): BranchScope {
  const ctx = useContext(Context);
  if (!ctx) {
    throw new Error("useBranchScope must be used inside BranchScopeProvider");
  }
  return ctx;
}

/**
 * The value to send as `branchId` on a scoped request - undefined for anyone
 * the server already pins, so the parameter is omitted entirely.
 */
export function useScopedBranchId(): string | undefined {
  return useBranchScope().branchId ?? undefined;
}
