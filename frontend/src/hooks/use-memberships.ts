"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { useScopedBranchId } from "@/lib/branch-scope";
import type {
  MembershipPlan,
  MembershipRecord,
  MembershipRedemption,
  MembershipStatus,
  PlanPatch,
  SoldMembership,
} from "@/types/membership";

/**
 * The three tiers are franchise-wide and seeded server-side; the memberships
 * sold against them are per branch.
 *
 * There is deliberately no "create plan" hook. Tier, price, duration and
 * benefit counts are the client's locked specification and the API refuses to
 * change them - a fourth tier is a product decision, not a form.
 */
export function useMembershipPlans(includeInactive = false) {
  return useQuery({
    queryKey: ["membership-plans", includeInactive],
    queryFn: () =>
      api.get<MembershipPlan[]>("/memberships/plans", {
        includeInactive: includeInactive ? "true" : undefined,
      }),
    staleTime: 5 * 60_000,
  });
}

export function useMemberships(status?: MembershipStatus) {
  const branchId = useScopedBranchId();

  return useQuery({
    queryKey: ["memberships", status, branchId],
    queryFn: () =>
      api.get<MembershipRecord[]>("/memberships", { status, branchId }),
  });
}

/** What one member has actually spent, and on what. */
export function useMembershipRedemptions(membershipId: string | null) {
  return useQuery({
    queryKey: ["membership-redemptions", membershipId],
    queryFn: () =>
      api.get<MembershipRedemption[]>(`/memberships/${membershipId}/redemptions`),
    enabled: Boolean(membershipId),
  });
}

function useMembershipInvalidation() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["memberships"] });
    queryClient.invalidateQueries({ queryKey: ["membership-plans"] });
    queryClient.invalidateQueries({ queryKey: ["membership-redemptions"] });
    // Membership standing shows in the customer list, so those rows move too.
    queryClient.invalidateQueries({ queryKey: ["customers"] });
  };
}

/**
 * Only the ALLOWANCES and isActive can be changed.
 *
 * That is the margin lever: raising the premium allowance gives members more
 * without touching what anyone was sold, whereas the benefit counts and prices
 * are fixed by the specification and rejected by the API.
 */
export function useUpdatePlan() {
  const invalidate = useMembershipInvalidation();

  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: PlanPatch }) =>
      api.patch<MembershipPlan>(`/memberships/plans/${id}`, patch),
    onSuccess: invalidate,
  });
}

/**
 * Offers a tier the salon does not currently sell.
 *
 * Only three tiers exist - silver, gold and royal - and the database allows one
 * plan per tier per salon, so this either creates a tier that has never existed
 * or RE-OFFERS one that was withdrawn. Withdrawing is a soft delete, so the
 * server resurrects the same row rather than inserting beside it; existing
 * members of that tier keep resolving through it.
 *
 * Only tier, name and price are sent. Everything else takes the server's
 * defaults - 60 days, no benefits - and is tuned afterwards through Edit tier,
 * which is the screen built for it.
 */
export function useCreatePlan() {
  const invalidate = useMembershipInvalidation();
  return useMutation({
    mutationFn: (input: { tier: "silver" | "gold" | "royal"; name: string; price: string }) =>
      api.post<MembershipPlan>("/memberships/plans", input),
    onSuccess: invalidate,
  });
}

/** Withdraws a tier from sale. Existing members keep what they paid for. */
export function useDeletePlan() {
  const invalidate = useMembershipInvalidation();
  return useMutation({
    mutationFn: (id: string) =>
      api.del<{ id: string }>(`/memberships/plans/${id}`),
    onSuccess: invalidate,
  });
}

/**
 * Sells a membership OUTSIDE a bill.
 *
 * The normal route is now a line on the bill, which is what puts the fee into
 * revenue - see the Memberships tab on the billing screen. This stays for a
 * correction or a backfill.
 */
export function useSellMembership() {
  const invalidate = useMembershipInvalidation();
  const branchId = useScopedBranchId();

  return useMutation({
    mutationFn: (input: {
      customerId: string;
      planId: string;
      startDate?: string;
    }) => api.post<SoldMembership>("/memberships", { ...input, branchId }),
    onSuccess: invalidate,
  });
}

export function useCancelMembership() {
  const invalidate = useMembershipInvalidation();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<{ id: string }>(`/memberships/${id}/cancel`),
    onSuccess: invalidate,
  });
}
