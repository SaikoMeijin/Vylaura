"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { Customer } from "@/types/customer";

/**
 * Records that a customer agreed to receive offers on WhatsApp, or asked not to.
 *
 * WHY THIS EXISTS AT THE COUNTER. Meta's Business Messaging Policy requires the
 * sender to hold evidence the individual affirmatively opted in, and is
 * explicit that handing over a phone number is not that. The campaign audience
 * refuses anyone without a recorded opt-in, so this is the only moment consent
 * can actually be obtained: while the person is stood in front of you.
 *
 * `source` records how it was obtained, because "we had their number" is not an
 * answer if Meta ever asks.
 */
export function useMarketingConsent() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      id,
      status,
    }: {
      id: string;
      status: "opted_in" | "opted_out";
    }) =>
      api.post<Pick<Customer, "id" | "marketingStatus">>(
        `/customers/${id}/marketing-consent`,
        { status, source: "counter" },
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
    },
  });
}
