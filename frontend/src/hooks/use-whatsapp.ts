"use client";

import { useRef } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api, type Paginated } from "@/lib/api/client";
import { useScopedBranchId } from "@/lib/branch-scope";
import type {
  CampaignPreview,
  CampaignStarted,
  CampaignStatus,
  WhatsAppMessage,
  WhatsAppStatus,
} from "@/types/engagement";
import type { CustomerCategory } from "@/types/customer";
import { uuid } from "@/lib/uuid";

export type Audience = {
  category?: CustomerCategory;
  isActive?: boolean;
  /**
   * Members whose plan lapsed in the last seven days and who have not been
   * sent a renewal reminder yet. Sending marks them, so they drop off this
   * list rather than being chased again next week.
   */
  recentlyLapsed?: boolean;
};

/** Owner+. Reports whether Meta business verification has completed. */
export function useWhatsAppStatus() {
  return useQuery({
    queryKey: ["whatsapp", "status"],
    queryFn: () => api.get<WhatsAppStatus>("/whatsapp/status"),
    staleTime: 5 * 60_000,
  });
}

export function useWhatsAppMessages(messageType?: "utility" | "marketing") {
  const branchId = useScopedBranchId();

  return useQuery({
    queryKey: ["whatsapp", "messages", messageType, branchId],
    queryFn: () =>
      api.getList<WhatsAppMessage>("/whatsapp/messages", {
        messageType,
        branchId,
        pageSize: 50,
      }),
    placeholderData: (previous: Paginated<WhatsAppMessage> | undefined) =>
      previous,
  });
}

/**
 * Audience size and cost BEFORE anything is sent, so an owner sees what a
 * campaign will cost and whether the daily cap will truncate it.
 */
export function useCampaignPreview() {
  const branchId = useScopedBranchId();

  return useMutation({
    mutationFn: (audience: Audience) =>
      api.post<CampaignPreview>("/whatsapp/campaigns/preview", {
        ...audience,
        branchId,
      }),
  });
}

/**
 * Starts a campaign. Returns 202 immediately - the send runs on the queue, so
 * this resolves with an id to watch rather than a finished result.
 *
 * ONE idempotency key per attempt, reused on retry, exactly as billing does.
 * Without it a retry after a dropped connection would start a second campaign
 * and message everyone twice. The key is cleared only once a campaign has
 * genuinely been accepted.
 */
export function useStartCampaign() {
  const branchId = useScopedBranchId();
  const key = useRef<string | null>(null);

  return useMutation({
    mutationFn: (input: Audience & { message: string }) => {
      key.current ??= uuid();
      return api.post<CampaignStarted>(
        "/whatsapp/campaigns",
        { ...input, branchId },
        { idempotencyKey: key.current },
      );
    },
    onSuccess: () => {
      key.current = null;
    },
  });
}

/**
 * Polls a running campaign until it reaches a terminal state.
 *
 * Two seconds is frequent enough to feel live on a send that takes tens of
 * seconds, and the interval switches itself off on done/failed rather than
 * hammering a finished campaign forever.
 */
export function useCampaignStatus(campaignId: string | null) {
  return useQuery({
    queryKey: ["whatsapp", "campaign", campaignId],
    queryFn: () => api.get<CampaignStatus>(`/whatsapp/campaigns/${campaignId}`),
    enabled: Boolean(campaignId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === "done" || status === "failed" ? false : 2000;
    },
  });
}
