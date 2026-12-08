"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";

export type GoogleConnection = {
  connected: boolean;
  accountEmail: string | null;
  connectedAt: string | null;
  locationId: string | null;
  /** Set when Google has since refused the stored token. Prompts a reconnect. */
  error: string | null;
  /** False means the SERVER is missing credentials, not the salon. */
  available: boolean;
  unavailableReason: string | null;
};

/** A location the connected Google account manages, to choose from. */
export type GoogleLocation = {
  /** `accounts/{a}/locations/{l}` - what the branch stores. */
  id: string;
  title: string;
  address: string | null;
};

/**
 * The locations this branch's Google connection can reach. Only fetched when
 * the owner is choosing one, because it asks Google each time.
 */
export function useGoogleLocations(branchId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["google-locations", branchId],
    queryFn: () => api.get<GoogleLocation[]>(`/branches/${branchId}/google/locations`),
    enabled,
    staleTime: 5 * 60_000,
  });
}

export function useGoogleConnection(branchId: string | null) {
  return useQuery({
    queryKey: ["branches", branchId, "google"],
    queryFn: () => api.get<GoogleConnection>(`/branches/${branchId}/google`),
    enabled: Boolean(branchId),
  });
}

/**
 * Starts the connection by asking the server where to send the owner.
 *
 * The URL is built server-side so the client never handles the client id, the
 * scope list, or the signing of the `state` value that ties the flow to this
 * branch.
 */
export function useGoogleAuthUrl() {
  return useMutation({
    mutationFn: (branchId: string) =>
      api.post<{ url: string }>(`/branches/${branchId}/google/auth-url`, {}),
  });
}

/**
 * Finishes it, from the callback page.
 *
 * Google redirects the browser back with a code; that navigation carries no
 * Authorization header, which is exactly why the redirect lands on a dashboard
 * page rather than on the API. The page then hands the code over on a normal
 * authenticated request.
 */
export function useGoogleConnect() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      branchId,
      code,
      state,
    }: {
      branchId: string;
      code: string;
      state: string;
    }) =>
      api.post<GoogleConnection>(`/branches/${branchId}/google/connect`, {
        code,
        state,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["branches"] });
      queryClient.invalidateQueries({ queryKey: ["reviews"] });
    },
  });
}

/** Disconnect, which also revokes the grant at Google rather than just forgetting it. */
export function useGoogleDisconnect() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (branchId: string) =>
      api.post<{ connected: false; revokedAtGoogle: boolean }>(
        `/branches/${branchId}/google/disconnect`,
        {},
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["branches"] });
      queryClient.invalidateQueries({ queryKey: ["reviews"] });
    },
  });
}

/** Uploads a logo image and returns the branch with its new logo URL. */
export function useUploadLogo() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ branchId, image }: { branchId: string; image: string }) =>
      api.post(`/branches/${branchId}/logo`, { image }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["branches"] });
    },
  });
}
