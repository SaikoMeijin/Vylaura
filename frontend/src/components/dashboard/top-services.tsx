import { formatMoney } from "@/lib/format";
import { EmptyState } from "@/components/ui/states";
import type { TopService } from "@/types/dashboard";

export function TopServices({ services }: { services: TopService[] }) {
  if (services.length === 0) {
    return <EmptyState title="Nothing billed this month yet" />;
  }

  const max = Math.max(...services.map((s) => s.count), 1);

  return (
    <ul className="space-y-3 p-5">
      {services.map((s) => (
        <li key={s.name} className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-cream">{s.name}</span>
            <span className="tabular shrink-0 text-muted">
              {formatMoney(s.revenue)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line-soft">
              <div
                className="h-full rounded-full bg-gold/70"
                style={{ width: `${(s.count / max) * 100}%` }}
              />
            </div>
            <span className="tabular w-10 shrink-0 text-right text-xs text-dim">
              {s.count}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
