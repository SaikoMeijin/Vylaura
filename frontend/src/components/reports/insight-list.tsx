import { AlertTriangle, Lightbulb, TrendingUp } from "lucide-react";
import { cn } from "@/lib/cn";
import { Card } from "@/components/ui/card";
import type { Insight, InsightTone } from "@/types/reports";

/**
 * What the month actually says.
 *
 * A figure on its own is not a report. This sits above every number on the
 * page because it is the part an owner reads: the findings are derived on the
 * server, so this list, the PDF and the spreadsheet cannot drift apart.
 */

const TONE: Record<
  InsightTone,
  { icon: typeof TrendingUp; label: string; rail: string; text: string }
> = {
  good: {
    icon: TrendingUp,
    label: "Strength",
    rail: "bg-success",
    text: "text-success",
  },
  watch: {
    icon: AlertTriangle,
    label: "Watch",
    rail: "bg-warning",
    text: "text-warning",
  },
  action: {
    icon: Lightbulb,
    label: "Action",
    rail: "bg-gold",
    text: "text-gold",
  },
};

export function InsightList({ insights }: { insights: Insight[] }) {
  if (insights.length === 0) return null;

  return (
    <section className="mb-5">
      <h2 className="mb-2.5 text-xs font-semibold tracking-wider text-gold/75 uppercase">
        What this month says
      </h2>

      <div className="grid gap-2.5 lg:grid-cols-2">
        {insights.map((insight) => {
          const tone = TONE[insight.tone];
          const Icon = tone.icon;

          return (
            <Card
              key={insight.title}
              className="relative overflow-hidden py-3.5 pr-4 pl-5"
            >
              {/* A colour rail rather than a coloured card: it marks the tone
                  without turning a page of findings into a traffic light. */}
              <span
                aria-hidden="true"
                className={cn("absolute inset-y-0 left-0 w-[3px]", tone.rail)}
              />

              <div className="flex items-start gap-3">
                <Icon
                  className={cn("mt-0.5 h-4 w-4 shrink-0", tone.text)}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p
                    className={cn(
                      "text-[0.65rem] font-semibold tracking-wider uppercase",
                      tone.text,
                    )}
                  >
                    {tone.label}
                  </p>
                  <p className="mt-0.5 text-sm font-medium text-cream">
                    {insight.title}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-dim">
                    {insight.detail}
                  </p>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
