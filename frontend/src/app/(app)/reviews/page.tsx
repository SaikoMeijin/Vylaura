"use client";

import { useState } from "react";
import { PlugZap, Star } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatDateTime } from "@/lib/format";
import {
  useApproveReply,
  useReviewStats,
  useReviewStatus,
  useReviews,
  useSkipReply,
} from "@/hooks/use-reviews";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorNote, ErrorState } from "@/components/ui/states";
import type { ReplyStatus, Review, ReviewSentiment } from "@/types/engagement";

const SENTIMENT_STYLE: Record<ReviewSentiment, string> = {
  positive: "border-success/35 bg-success-wash text-success",
  neutral: "border-line bg-card-hover text-dim",
  negative: "border-error/40 bg-error-wash text-error",
};

const FILTERS: [ReplyStatus | undefined, string][] = [
  [undefined, "All"],
  ["awaiting_approval", "Needs approval"],
  ["sent", "Replied"],
  ["none", "No draft"],
  ["skipped", "Skipped"],
];

export default function ReviewsPage() {
  const [filter, setFilter] = useState<ReplyStatus | undefined>(undefined);

  const status = useReviewStatus();
  const stats = useReviewStats();
  const reviews = useReviews(filter);

  const rows = reviews.data?.data ?? [];

  return (
    <div className="px-5 py-6 md:px-8">
      <PageHeader
        title="Reviews"
        subtitle="Google reviews, and the replies going back"
      />

      {/*
       * Honest connection state. Google Business Profile needs a restricted
       * scope, so this page will legitimately be empty until it is granted -
       * saying so beats an empty list that looks like a bug.
       */}
      {status.data && !status.data.googleConfigured && (
        <div className="mb-5 flex items-start gap-3 rounded-lg border border-warning/40 bg-warning-wash px-4 py-3">
          <PlugZap
            className="mt-0.5 h-4 w-4 shrink-0 text-warning"
            aria-hidden="true"
          />
          <div>
            <p className="text-sm font-medium text-cream">
              Google Business Profile is not connected yet
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-dim">
              {status.data.note} Reviews will appear here automatically once
              access is granted. Nothing else needs changing.
              {!status.data.aiConfigured &&
                " AI-drafted replies are also switched off until an API key is set."}
            </p>
          </div>
        </div>
      )}

      {stats.data && stats.data.total > 0 && (
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatTile
            label="Average rating"
            value={stats.data.averageRating}
            accent
          />
          <StatTile label="Total reviews" value={String(stats.data.total)} />
          <StatTile
            label="Awaiting approval"
            value={String(stats.data.pendingApproval)}
          />
          <StatTile label="Replied" value={String(stats.data.replied)} />
        </div>
      )}

      <div className="mb-5 flex flex-wrap gap-1.5">
        {FILTERS.map(([value, label]) => (
          <button
            key={label}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={cn(
              "rounded-lg border px-3 py-2 text-sm transition-colors",
              filter === value
                ? "border-gold/45 bg-gold-wash text-gold"
                : "border-line text-dim hover:text-cream",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {reviews.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-36 w-full" />
          ))}
        </div>
      ) : reviews.error ? (
        <Card>
          <ErrorState error={reviews.error} onRetry={() => reviews.refetch()} />
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            title="No reviews here"
            hint={
              status.data?.googleConfigured
                ? "Nothing matches this filter yet."
                : "Reviews start arriving once Google Business Profile is connected."
            }
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {rows.map((review) => (
            <ReviewCard key={review.id} review={review} />
          ))}
        </div>
      )}
    </div>
  );
}

function ReviewCard({ review }: { review: Review }) {
  const approve = useApproveReply();
  const skip = useSkipReply();
  const [draft, setDraft] = useState(review.aiReply ?? "");
  const [editing, setEditing] = useState(false);

  const needsApproval = review.replyStatus === "awaiting_approval";

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Stars rating={review.rating} />
          <p className="mt-1.5 font-medium text-cream">{review.authorName}</p>
          <p className="text-xs text-dim">
            {formatDateTime(review.postedAt)} · {review.branchName}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {review.sentiment && (
            <Badge className={SENTIMENT_STYLE[review.sentiment]}>
              {review.sentiment}
            </Badge>
          )}
          {review.replyStatus === "sent" && (
            <Badge className="border-success/35 bg-success-wash text-success">
              Reply sent
            </Badge>
          )}
          {review.replyStatus === "skipped" && (
            <Badge className="border-line bg-card-hover text-dim">Skipped</Badge>
          )}
        </div>
      </div>

      {review.text && (
        <p className="mt-3 text-sm leading-relaxed text-cream">{review.text}</p>
      )}

      {review.aiReply && (
        <div className="mt-4 rounded-lg border border-gold/25 bg-gold-wash p-4">
          <p className="mb-1.5 text-xs font-semibold tracking-wider text-gold/75 uppercase">
            {review.replyStatus === "sent" ? "Reply sent" : "AI draft"}
          </p>

          {editing ? (
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={4}
              aria-label="Edit reply"
              className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-cream focus:border-gold/60 focus:outline-none"
            />
          ) : (
            <p className="text-sm leading-relaxed text-cream">
              {review.aiReply}
            </p>
          )}

          {needsApproval && (
            <>
              <div className="mt-3">
                <ErrorNote error={approve.error ?? skip.error} />
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  disabled={approve.isPending}
                  onClick={() =>
                    approve.mutate({
                      id: review.id,
                      reply: editing ? draft.trim() : undefined,
                    })
                  }
                >
                  {approve.isPending
                    ? "Sending…"
                    : editing
                      ? "Send edited reply"
                      : "Approve & send"}
                </Button>

                <Button size="sm" onClick={() => setEditing((v) => !v)}>
                  {editing ? "Cancel edit" : "Edit reply"}
                </Button>

                <Button
                  size="sm"
                  variant="ghost"
                  disabled={skip.isPending}
                  onClick={() => skip.mutate(review.id)}
                >
                  Skip
                </Button>
              </div>
            </>
          )}
        </div>
      )}

      {/* A negative review is deliberately held for a human. Say why, rather
          than leaving an owner wondering where the draft went. */}
      {!review.aiReply && review.replyStatus === "none" && (
        <p className="mt-3 text-xs text-dim">
          No draft yet. Drafts are generated in the background, and negative
          reviews always wait for an owner to approve before anything is sent.
        </p>
      )}
    </Card>
  );
}

function Stars({ rating }: { rating: number }) {
  return (
    <span className="flex gap-0.5" aria-label={`${rating} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={cn(
            "h-4 w-4",
            n <= rating ? "fill-gold text-gold" : "text-line",
          )}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

function StatTile({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <Card className="px-5 py-4">
      <p className="text-xs tracking-wider text-gold/75 uppercase">{label}</p>
      <p
        className={cn(
          "tabular mt-1 text-2xl font-bold",
          accent ? "text-gold" : "text-cream",
        )}
      >
        {value}
      </p>
    </Card>
  );
}
