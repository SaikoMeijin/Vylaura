import { cn } from "@/lib/cn";
import { Card } from "@/components/ui/card";

export function KpiCard({
  label,
  value,
  hint,
  accent,
}: {
  label: string;
  value: string;
  hint?: string;
  accent?: boolean;
}) {
  return (
    /* Tighter padding and a smaller figure on a phone, where these sit two
       across at roughly 175px each. At md everything reverts to the original
       px-5 py-4 / text-2xl card. */
    <Card className="px-4 py-3.5 md:px-5 md:py-4">
      <p className="text-xs tracking-wider text-gold/75 uppercase">{label}</p>
      <p
        className={cn(
          "tabular mt-1 text-xl font-bold md:text-2xl",
          accent ? "text-gold" : "text-cream",
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 text-xs text-dim">{hint}</p>}
    </Card>
  );
}
