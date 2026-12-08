"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { Me, Permission } from "@/types/auth";

/**
 * The signed-in user, their role, branch and permissions.
 *
 * retry is off deliberately: a 403 NOT_INVITED is a final answer, and the
 * access-denied screen should appear immediately rather than after three
 * identical refusals.
 */
export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: () => api.get<Me>("/auth/me"),
    retry: false,
    staleTime: 5 * 60_000,
  });
}

/**
 * Whether to SHOW a control. Not a security check - the server re-checks every
 * action independently, so a hidden button is a courtesy, never a guarantee.
 */
export function can(
  me: Me | undefined,
  permission: Permission | Permission[],
): boolean {
  if (!me) return false;
  const wanted = Array.isArray(permission) ? permission : [permission];
  return wanted.some((p) => me.permissions.includes(p));
}
