"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, downloadFile, type Paginated } from "@/lib/api/client";
import type { DraftService, MenuDraft } from "./use-menu-import";

/**
 * Vylaura's own administration, not a salon's.
 *
 * These call `/api/v1/platform/*`, which is a separate router behind separate
 * authentication. A salon account gets a flat refusal here, and a platform
 * account gets nothing extra inside the salon app - holding both requires an
 * explicit grant in both places.
 *
 * NOTHING HERE READS A SALON'S DATA. Counts, configuration, and the accounts
 * Vylaura itself created. That boundary is what keeps the Data Processing
 * Addendum true, and it is asserted by a test against the route file.
 */

export type PlatformMe = {
  id: string;
  email: string;
  name: string;
  totals: {
    franchises: number;
    suspended: number;
    branches: number;
    users: number;
    /** Provisioned but no catalogue yet, so they cannot bill at all. */
    onboarding: number;
    /** Set up, then nothing billed for a fortnight. */
    quiet: number;
  };
};

export type FranchiseRow = {
  id: string;
  name: string;
  gstin: string | null;
  phone: string | null;
  createdAt: string;
  suspendedAt: string | null;
  suspendedReason: string | null;
  branches: number;
  users: number;
  staff: number;
  services: number;
  customers: number;
  /** The health signal: a salon that has not billed recently has a problem. */
  lastInvoiceAt: string | null;
};

export function usePlatformMe() {
  return useQuery({
    queryKey: ["platform", "me"],
    queryFn: () => api.get<PlatformMe>("/platform/me"),
    retry: false,
  });
}

export type FranchiseQuery = {
  q?: string;
  status?: "active" | "suspended" | "onboarding" | "quiet";
  sort?: "name" | "activity" | "newest";
  page: number;
  pageSize: number;
};

/**
 * Paged and filtered on the server. At a few salons this could have stayed a
 * single fetch; at a few hundred, sending every row to the browser to filter
 * there means a slow page that gets slower with every salon signed.
 *
 * `placeholderData` keeps the previous page on screen while the next one loads,
 * so typing in the search box does not blank the table on every keystroke.
 */
export function useFranchises(query: FranchiseQuery) {
  return useQuery({
    queryKey: ["platform", "franchises", query],
    queryFn: () =>
      api.getList<FranchiseRow>("/platform/franchises", { ...query }),
    placeholderData: (prev: Paginated<FranchiseRow> | undefined) => prev,
  });
}

export type ProvisionInput = {
  franchiseName: string;
  gstin?: string | null;
  address?: string | null;
  phone?: string | null;
  branch: {
    code: string;
    name: string;
    address?: string | null;
    phone?: string | null;
  };
  owner: { name: string; email: string; phone?: string | null };
};

/** Opens a salon: franchise, first branch, first Super Owner, standard plans. */
export function useProvisionFranchise() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: ProvisionInput) =>
      api.post<{
        franchise: { id: string; name: string };
        branch: { id: string; code: string };
        owner: { email: string };
      }>("/platform/franchises", input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });
}

/**
 * Suspends or restores a whole franchise.
 *
 * Nobody at a suspended salon can sign in, from their next request. Nothing is
 * deleted: a billing dispute is not a reason to destroy their records.
 */
export function useSuspendFranchise() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      id,
      suspend,
      reason,
    }: {
      id: string;
      suspend: boolean;
      reason?: string;
    }) =>
      api.post(
        `/platform/franchises/${id}/${suspend ? "suspend" : "reactivate"}`,
        suspend ? { reason } : {},
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });
}

/** An extra Super Owner. The recovery path for a lost owner account. */
export function useAppointOwner() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      franchiseId,
      name,
      email,
    }: {
      franchiseId: string;
      name: string;
      email: string;
    }) =>
      api.post<{ id: string; email: string }>(
        `/platform/franchises/${franchiseId}/owners`,
        { name, email },
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });
}

export type FranchiseDetail = {
  id: string;
  name: string;
  gstin: string | null;
  address: string | null;
  phone: string | null;
  createdAt: string;
  suspendedAt: string | null;
  suspendedReason: string | null;
  owners: {
    id: string;
    name: string;
    email: string;
    isActive: boolean;
    hasSignedIn: boolean;
  }[];
  branches: { id: string; code: string; name: string; isArchived: boolean }[];
};

/** One salon's particulars, its owners and its branches. Never its data. */
export function useFranchiseDetail(id: string | null) {
  return useQuery({
    queryKey: ["platform", "franchises", id],
    queryFn: () => api.get<FranchiseDetail>(`/platform/franchises/${id}`),
    enabled: Boolean(id),
  });
}

/** Edits a salon's own particulars, for when they ask us to. */
export function useUpdateFranchise() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      patch: {
        name?: string;
        gstin?: string | null;
        address?: string | null;
        phone?: string | null;
      };
    }) => api.patch(`/platform/franchises/${id}`, patch),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });
}

/**
 * Edits a branch's particulars on the salon's behalf.
 *
 * The branch CODE is deliberately not editable: it is the invoice-number prefix
 * and every bill that branch has ever raised carries it.
 */
export function useUpdateBranchDetails() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      franchiseId,
      branchId,
      patch,
    }: {
      franchiseId: string;
      branchId: string;
      patch: { name?: string; address?: string | null; phone?: string | null };
    }) =>
      api.patch(
        `/platform/franchises/${franchiseId}/branches/${branchId}`,
        patch,
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });
}

/* ----------------------------------------------------------------------
 * ONBOARDING A SALON'S MENU
 *
 * A salon cannot raise one bill until its catalogue exists, which is why
 * "Needs setup" is a bucket on this screen. At onboarding the price list
 * usually arrives as a spreadsheet attached to an email, before the owner has
 * ever signed in, so it has to be loadable on their behalf.
 *
 * These deliberately mirror the owner's own import rather than replacing it.
 * Same spreadsheet, same parse, same confirmation gate, same commit on the
 * server. Only the person doing the typing differs.
 * ---------------------------------------------------------------------- */

/** Reads an uploaded spreadsheet into a draft. Exact, no model involved. */
export function useParsePlatformMenu() {
  return useMutation({
    mutationFn: (file: string) =>
      api.post<MenuDraft>("/platform/menu/parse", { file }),
  });
}

/**
 * Writes the reviewed rows into one salon's catalogue.
 *
 * Sends what is ON SCREEN after any corrections, not what was parsed earlier.
 * The server re-validates every row and refuses a suspended salon.
 */
export function useCommitPlatformMenu(franchiseId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (rows: Omit<DraftService, "warning">[]) =>
      api.post<{ categoriesCreated: number; servicesCreated: number }>(
        `/platform/franchises/${franchiseId}/menu`,
        { rows },
      ),
    onSuccess: () => {
      // The Services count and the "Needs setup" chip both move.
      queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });
}

/** The blank spreadsheet, to send a salon before they start. */
export function downloadPlatformTemplate() {
  return downloadFile("/platform/menu/template", "vylaura-menu-template.xlsx");
}

/** Whether the paste box works on this server, or only the spreadsheet does. */
export function usePlatformMenuStatus() {
  return useQuery({
    queryKey: ["platform", "menu-status"],
    queryFn: () =>
      api.get<{
        templateAvailable: boolean;
        pasteAvailable: boolean;
        note: string;
      }>("/platform/menu/status"),
  });
}

/**
 * Structures a pasted price list with a model.
 *
 * Convenience, not accuracy. It earns its place only because nothing it
 * produces is written until somebody has read the rows and pressed Confirm.
 */
export function usePastePlatformMenu() {
  return useMutation({
    mutationFn: (text: string) =>
      api.post<MenuDraft>("/platform/menu/paste", { text }),
  });
}

/* ----------------------------------------------------------------------
 * VYLAURA'S OWN STAFF
 *
 * A separate table from `app_user`, with no franchise. These accounts can open
 * salons and lift suspensions, so the list of who holds one has to be visible
 * rather than something only the database knows.
 * ---------------------------------------------------------------------- */

export type PlatformAdminRow = {
  id: string;
  email: string;
  name: string;
  isActive: boolean;
  lastSeenAt: string | null;
  /** False means added but never signed in yet. */
  hasSignedIn: boolean;
  createdAt: string;
};

export function usePlatformAdmins() {
  return useQuery({
    queryKey: ["platform", "admins"],
    queryFn: () => api.get<PlatformAdminRow[]>("/platform/admins"),
  });
}

export function useAddPlatformAdmin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; email: string }) =>
      api.post<PlatformAdminRow>("/platform/admins", input),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["platform", "admins"] }),
  });
}

/**
 * The server refuses to deactivate the last active administrator, and refuses
 * to let anyone deactivate themselves. With none left, nobody can open a salon
 * or lift a suspension, and the only way back is a hand-written database
 * insert - the situation this whole surface exists to replace.
 */
export function useSetPlatformAdminActive() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      api.post<{ id: string; isActive: boolean }>(
        `/platform/admins/${id}/${active ? "reactivate" : "deactivate"}`,
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["platform", "admins"] }),
  });
}

/* ----------------------------------------------------------------------
 * WHATSAPP MARKETING QUOTA
 *
 * The included allowance is 300 marketing messages per branch per calendar
 * month, and everything beyond it is billed on to the salon. It used to live in
 * the branch settings a salon edits itself, which meant the party paying the
 * overage could raise their own ceiling. It is set here instead.
 *
 * Quota and usage always travel together. "Raise it to 2000" is a different
 * decision for a branch that used 40 of 300 than for one that hit the ceiling
 * on the 8th and has not been able to send since, and a bare number cannot tell
 * those apart.
 * -------------------------------------------------------------------- */

export type BranchQuota = {
  id: string;
  code: string;
  name: string;
  quota: number;
  /** Marketing messages sent this calendar month, in salon time. */
  used: number;
};

export function useBranchQuotas(franchiseId: string | null) {
  return useQuery({
    queryKey: ["platform", "whatsapp-quota", franchiseId],
    queryFn: () =>
      api.get<BranchQuota[]>(`/platform/franchises/${franchiseId}/whatsapp-quota`),
    enabled: franchiseId !== null,
  });
}

export function useSetBranchQuota() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      franchiseId,
      branchId,
      monthlyMarketingCap,
    }: {
      franchiseId: string;
      branchId: string;
      monthlyMarketingCap: number;
    }) =>
      api.patch(
        `/platform/franchises/${franchiseId}/branches/${branchId}/whatsapp-quota`,
        { monthlyMarketingCap },
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });
}

/**
 * CHANGES WHO SIGNS IN AS THE SALON'S OWNER.
 *
 * The address is the credential - there is no password - so this hands access
 * from one Google account to another. The server clears the identity binding so
 * the new account can bind on its first sign-in, and checks the address is not
 * already in use anywhere on the platform.
 */
export function useUpdateFranchiseOwner() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      franchiseId,
      userId,
      patch,
    }: {
      franchiseId: string;
      userId: string;
      patch: { name?: string; email?: string };
    }) =>
      api.patch(
        `/platform/franchises/${franchiseId}/owners/${userId}`,
        patch,
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });
}
