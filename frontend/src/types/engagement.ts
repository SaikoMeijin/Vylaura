export type ReviewSentiment = "positive" | "neutral" | "negative";
export type ReplyStatus = "none" | "awaiting_approval" | "sent" | "skipped";

export type Review = {
  id: string;
  rating: number;
  authorName: string;
  text: string | null;
  sentiment: ReviewSentiment | null;
  /** The AI draft, waiting for an owner to approve or edit it. */
  aiReply: string | null;
  replyStatus: ReplyStatus;
  postedAt: string;
  repliedAt: string | null;
  branchName: string;
};

export type ReviewStats = {
  total: number;
  averageRating: string;
  pendingApproval: number;
  replied: number;
  distribution: Record<string, number>;
};

/** Whether the integrations are actually connected yet. */
export type ReviewStatus = {
  googleConfigured: boolean;
  aiConfigured: boolean;
  note: string;
};

export type WhatsAppStatus = {
  configured: boolean;
  note: string;
};

export type CampaignPreview = {
  audienceSize: number;
  sentThisMonth: number;
  monthlyCap: number;
  remainingThisMonth: number;
  willSend: number;
  estimatedCost: string;
  /**
   * True when the monthly cap cannot cover the whole audience. The send is then
   * REFUSED outright with 429 RATE_LIMITED - it is not truncated and it does
   * not partially go out, so the UI must not imply otherwise.
   */
  willTruncate: boolean;
};

/** POST /whatsapp/campaigns - 202. The send itself runs on the queue. */
export type CampaignStarted = {
  campaignId: string;
  audienceSize: number;
  /** True when the Idempotency-Key matched a campaign already in flight. */
  replayed: boolean;
};

export type CampaignState = "queued" | "sending" | "done" | "failed";

/** GET /whatsapp/campaigns/:id - the poll target, with live counters. */
export type CampaignStatus = {
  campaignId: string;
  status: CampaignState;
  total: number;
  sent: number;
  failed: number;
  /** Returned for reporting. The campaign screen deliberately hides it. */
  estimatedCost: string;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
};

export type WhatsAppMessage = {
  id: string;
  phone: string;
  /** null for a campaign to someone with no customer record. */
  customerName: string | null;
  messageType: "utility" | "marketing";
  templateName: string | null;
  status: string;
  errorMessage: string | null;
  sentAt: string | null;
  createdAt: string;
};
