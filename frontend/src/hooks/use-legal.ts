"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";

export type LegalStatus = {
  /** What the SERVER says is in force. Never decided by this client. */
  required: { terms: string; privacy: string };
  accepted: boolean;
  acceptedAt: string | null;
  acceptedByName: string | null;
  acceptedVersions: { terms: string; privacy: string } | null;
  /**
   * Whether THIS user is the one who has to act. True only for a Super Owner
   * of a salon that has not accepted the current versions; everybody else
   * carries on working.
   */
  mustAccept: boolean;
};

/**
 * The salon's acceptance of the Terms.
 *
 * retry is off for the same reason as useMe: the answer is a decision the
 * server already made, and the shell is waiting on this before it renders.
 */
export function useLegalStatus() {
  return useQuery({
    queryKey: ["legal-status"],
    queryFn: () => api.get<LegalStatus>("/legal/acceptance"),
    retry: false,
    staleTime: 5 * 60_000,
  });
}

/**
 * Records acceptance. Sends NO BODY on purpose.
 *
 * The server decides which versions are being accepted. A client that could
 * name the version could claim to have accepted one nobody was shown, which is
 * the exact claim the record exists to answer.
 */
export function useAcceptTerms() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<{ acceptedAt: string }>("/legal/acceptance", {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["legal-status"] }),
  });
}
