"use client";

import { useState } from "react";
import { PlugZap, Send } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatDateTime, formatPhone } from "@/lib/format";
import {
  useCampaignPreview,
  useCampaignStatus,
  useStartCampaign,
  useWhatsAppMessages,
  useWhatsAppStatus,
  type Audience,
} from "@/hooks/use-whatsapp";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/field";
import { SkeletonRows } from "@/components/ui/skeleton";
import { EmptyState, ErrorNote, ErrorState } from "@/components/ui/states";
import type { CampaignStatus } from "@/types/engagement";

const MAX_MESSAGE = 700;

const SEGMENTS: { label: string; audience: Audience }[] = [
  { label: "Everyone", audience: {} },
  { label: "Regular", audience: { category: "regular" } },
  { label: "New", audience: { category: "new" } },
  /* The win-back segment. Somebody who kept coming back and then stopped is
     the highest-value person to reach, which is exactly why category and
     isActive are separate fields. */
  { label: "Lapsed regulars", audience: { category: "regular", isActive: false } },
  { label: "All inactive", audience: { isActive: false } },
  /*
   * The renewal conversation, and the one with the shortest window. A week
   * after a plan lapses the customer still thinks of themselves as a member;
   * a month later they do not.
   *
   * Anyone already messaged drops off this list automatically once the
   * campaign has reached them, so an owner working through lapsed members
   * never chases the same person twice.
   */
  { label: "Membership just expired", audience: { recentlyLapsed: true } },
];

export default function WhatsAppPage() {
  const status = useWhatsAppStatus();
  const messages = useWhatsAppMessages();
  const preview = useCampaignPreview();
  const start = useStartCampaign();

  const [segment, setSegment] = useState(0);
  const [message, setMessage] = useState("");
  /* The campaign being watched. Sending happens on the queue now, so the
     screen follows it rather than blocking on the request. */
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [wasReplay, setWasReplay] = useState(false);

  const progress = useCampaignStatus(campaignId);
  const running =
    progress.data?.status === "queued" || progress.data?.status === "sending";

  const audience = SEGMENTS[segment]!.audience;
  const tooLong = message.length > MAX_MESSAGE;
  const empty = message.trim().length === 0;

  return (
    <div className="px-5 py-6 md:px-8">
      <PageHeader
        title="WhatsApp"
        subtitle="Promotional campaigns, and what has been delivered"
      />

      {status.data && !status.data.configured && (
        <div className="mb-5 flex items-start gap-3 rounded-lg border border-warning/40 bg-warning-wash px-4 py-3">
          <PlugZap
            className="mt-0.5 h-4 w-4 shrink-0 text-warning"
            aria-hidden="true"
          />
          <div>
            <p className="text-sm font-medium text-cream">
              WhatsApp is not connected yet
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-dim">
              {status.data.note} Campaigns cannot be sent until it is:
              attempting one is refused outright rather than queued. You can
              still check audience sizes below.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <Card className="p-5">
          <h2 className="text-[0.95rem] font-semibold text-cream">
            New campaign
          </h2>

          <div className="mt-4 space-y-2">
            <Label>Who receives it</Label>
            <div className="flex flex-wrap gap-1.5">
              {SEGMENTS.map((s, i) => (
                <button
                  key={s.label}
                  type="button"
                  aria-pressed={segment === i}
                  onClick={() => {
                    setSegment(i);
                    preview.reset();
                    setCampaignId(null);
                  }}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-sm transition-colors",
                    segment === i
                      ? "border-gold/45 bg-gold-wash text-gold"
                      : "border-line text-dim hover:text-cream",
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 space-y-1.5">
            <Label htmlFor="wa-message">Message</Label>
            <textarea
              id="wa-message"
              rows={5}
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                setCampaignId(null);
              }}
              placeholder="e.g. Diwali offer. 20% off all colour services this week at Hair Adda."
              className="w-full rounded-lg border border-line bg-bg px-3.5 py-2.5 text-sm text-cream placeholder:text-dim/70 focus:border-gold/60 focus:outline-none"
            />
            <p
              className={cn(
                "tabular text-xs",
                tooLong ? "text-error" : "text-dim",
              )}
            >
              {message.length} / {MAX_MESSAGE}
            </p>
          </div>

          {/* Audience and cap before committing. Per-message cost is
              deliberately NOT shown here - the person sending a campaign is
              not the person who signs off on spend, and putting a rupee figure
              in front of them just makes them hesitate over a decision that is
              not theirs. The server still returns it for reporting. */}
          {preview.data && (
            <div className="mt-4 space-y-1.5 rounded-lg border border-line bg-card-hover px-4 py-3 text-sm">
              <Row
                label="Audience"
                value={`${preview.data.audienceSize} customer${preview.data.audienceSize === 1 ? "" : "s"}`}
              />
              <Row
                label="Will send now"
                value={String(preview.data.willSend)}
              />
              <Row
                label="Monthly cap"
                value={`${preview.data.sentThisMonth} / ${preview.data.monthlyCap} used`}
              />

              {/*
                WARN ON THE APPROACH, NOT ON ARRIVAL.
                `willTruncate` only fires once this campaign already exceeds the
                cap - by which point the send is refused and the person is
                stuck. A salon planning its month needs to see the ceiling
                coming while it can still do something about it, so the bar is
                shown from 75% and turns amber there.
                The cap itself is set by Vylaura, not by the salon, so the
                remedy is to ask rather than to change a setting - and the copy
                has to say so or they will go hunting through Settings for a
                field that is deliberately not there.
              */}
              {preview.data.monthlyCap > 0 && !preview.data.willTruncate && (() => {
                const usedFraction = preview.data.sentThisMonth / preview.data.monthlyCap;
                if (usedFraction < 0.75) return null;
                return (
                  <div className="pt-1">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-line">
                      <div
                        className="h-full rounded-full bg-warning transition-all"
                        style={{ width: `${Math.min(100, Math.round(usedFraction * 100))}%` }}
                      />
                    </div>
                    <p className="pt-1.5 text-xs text-warning">
                      {preview.data.remainingThisMonth} of{" "}
                      {preview.data.monthlyCap} messages left this month. Contact
                      Vylaura if you need a higher allowance.
                    </p>
                  </div>
                );
              })()}

              {preview.data.willTruncate && (
                <p className="pt-1 text-xs text-warning">
                  Over this month&apos;s cap. The whole campaign will be
                  refused, not trimmed. Only {preview.data.remainingThisMonth}{" "}
                  of {preview.data.monthlyCap} messages are left this month.
                  Narrow the audience, or send the rest next month.
                </p>
              )}
            </div>
          )}

          <div className="mt-4">
            <ErrorNote error={preview.error ?? start.error} />
          </div>

          {progress.data && (
            <CampaignProgress status={progress.data} wasReplay={wasReplay} />
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              disabled={preview.isPending}
              onClick={() => preview.mutate(audience)}
            >
              {preview.isPending ? "Checking…" : "Check audience"}
            </Button>

            <Button
              variant="primary"
              disabled={
                start.isPending ||
                running ||
                empty ||
                tooLong ||
                !preview.data ||
                preview.data.willTruncate ||
                preview.data.audienceSize === 0
              }
              onClick={() => {
                const size = preview.data?.willSend ?? 0;
                if (
                  window.confirm(
                    `Send this message to ${size} customer${size === 1 ? "" : "s"}?`,
                  )
                ) {
                  start.mutate(
                    { ...audience, message: message.trim() },
                    {
                      onSuccess: (started) => {
                        setCampaignId(started.campaignId);
                        setWasReplay(started.replayed);
                        setMessage("");
                        preview.reset();
                      },
                    },
                  );
                }
              }}
            >
              <Send className="h-4 w-4" />
              {start.isPending
                ? "Starting…"
                : running
                  ? "Sending…"
                  : "Send campaign"}
            </Button>
          </div>

          {!preview.data && (
            <p className="mt-2 text-xs text-dim">
              Check the audience first. It confirms how many people this
              reaches before anything goes out.
            </p>
          )}
        </Card>

        <Card className="overflow-hidden">
          <CardHeader title="Recent messages" />

          {messages.isLoading ? (
            <SkeletonRows rows={6} />
          ) : messages.error ? (
            <ErrorState
              error={messages.error}
              onRetry={() => messages.refetch()}
            />
          ) : (messages.data?.data.length ?? 0) === 0 ? (
            <EmptyState
              title="Nothing sent yet"
              hint="Bills go out automatically after billing, and campaigns appear here too."
            />
          ) : (
            <ul className="divide-y divide-line-soft">
              {messages.data!.data.map((m) => (
                <li
                  key={m.id}
                  className="flex items-center justify-between gap-3 px-5 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm text-cream">
                      {m.customerName ?? formatPhone(m.phone)}
                    </p>
                    <p className="tabular text-xs text-dim">
                      {m.customerName ? `${formatPhone(m.phone)} · ` : ""}
                      {formatDateTime(m.createdAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge className="border-line bg-card-hover text-dim">
                      {m.messageType}
                    </Badge>
                    <span className="text-xs text-dim capitalize">
                      {m.status}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}


/**
 * Live progress for a queued campaign.
 *
 * Deliberately shows no cost - the person sending is not the person who signs
 * off on spend. Counters come from the poll and tick up while the queue works
 * through the audience.
 */
function CampaignProgress({
  status,
  wasReplay,
}: {
  status: CampaignStatus;
  wasReplay: boolean;
}) {
  const done = status.status === "done";
  const failed = status.status === "failed";
  const handled = status.sent + status.failed;
  const percent =
    status.total === 0 ? 0 : Math.round((handled / status.total) * 100);

  return (
    <div
      className={cn(
        "mt-3 rounded-lg border px-3.5 py-3",
        failed
          ? "border-error/40 bg-error-wash"
          : done
            ? "border-success/40 bg-success-wash"
            : "border-gold/35 bg-gold-wash",
      )}
      aria-live="polite"
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-medium text-cream">
          {failed
            ? "Campaign failed"
            : done
              ? wasReplay
                ? "Already sent, nothing went twice"
                : "Campaign sent"
              : status.status === "queued"
                ? "Queued…"
                : "Sending…"}
        </p>
        <p className="tabular text-xs text-dim">
          {handled} / {status.total}
        </p>
      </div>

      {!done && !failed && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line-soft">
          <div
            className="h-full rounded-full bg-gold transition-[width] duration-500"
            style={{ width: `${percent}%` }}
          />
        </div>
      )}

      <p className="mt-1.5 text-xs text-dim">
        {status.sent} delivered
        {status.failed > 0 && ` · ${status.failed} failed`}
        {!done && !failed && " · you can leave this page, it keeps sending"}
      </p>

      {/* The API writes this for a person to read. */}
      {status.error && (
        <p className="mt-1.5 text-xs text-error">{status.error}</p>
      )}
    </div>
  );
}

function Row({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-dim">{label}</span>
      <span
        className={cn(
          "tabular font-medium",
          accent ? "text-gold" : "text-cream",
        )}
      >
        {value}
      </span>
    </div>
  );
}
