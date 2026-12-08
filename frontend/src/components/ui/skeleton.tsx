import { cn } from "@/lib/cn";

/**
 * Loading placeholders, not spinners. A skeleton keeps the layout from
 * jumping when data lands, which matters most on the billing screen where a
 * receptionist is aiming at a button that has not moved.
 */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div className={cn("animate-pulse rounded-md bg-card-hover", className)} />
  );
}

export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2 p-4">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-11 w-full" />
      ))}
    </div>
  );
}
