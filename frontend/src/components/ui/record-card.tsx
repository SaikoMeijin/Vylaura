"use client";

import { cn } from "@/lib/cn";

/**
 * The phone's replacement for a table row.
 *
 * Every list in this app is a table between 44rem and 64rem wide sitting in a
 * horizontal scroller. That is correct on a desktop and unusable on a phone:
 * a 390px screen shows a third of a row, so reading one customer means
 * scrolling sideways and back, per row, forever.
 *
 * These cards carry the SAME data - nothing is dropped, because a manager
 * checking takings on the way home needs the figure, not a summary. What
 * changes is the arrangement: the identifying field goes on top at full
 * width, the figures go underneath in a label-over-value grid, and the row
 * becomes one tap target.
 *
 * PHONES ONLY. Every use is inside a `md:hidden` wrapper, paired with the
 * untouched table in a `hidden md:block` one. Desktop never renders these.
 */

export function RecordCardList({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <ul className={cn("space-y-2.5", className)}>{children}</ul>
  );
}

export function RecordCard({
  children,
  /* Given when the whole card navigates somewhere, as a table row with a
     linked name does. The card becomes the tap target rather than the name,
     which is a 40px-wide target on a phone. */
  onClick,
  className,
  label,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
  /* What a screen reader announces for the tap target. Without it the button
     reads out the card's entire contents as its name. */
  label?: string;
}) {
  const body = (
    <div
      className={cn(
        "rounded-xl border border-line-soft bg-card px-4 py-3.5",
        onClick && "transition-colors active:bg-card-hover",
        className,
      )}
    >
      {children}
    </div>
  );

  if (!onClick) return <li>{body}</li>;

  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className="block w-full text-left"
      >
        {body}
      </button>
    </li>
  );
}

/**
 * The top line: what the row IS, plus the one figure or badge that decides
 * whether the reader needs to look further.
 */
export function RecordCardHeader({
  title,
  subtitle,
  trailing,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  trailing?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium text-cream">{title}</div>
        {subtitle && (
          <div className="mt-0.5 truncate text-xs text-dim">{subtitle}</div>
        )}
      </div>
      {trailing && <div className="shrink-0 text-right">{trailing}</div>}
    </div>
  );
}

/**
 * The remaining columns, as label-over-value pairs.
 *
 * Two per row by default. Three fits the narrow numeric ones - date, count,
 * amount - and anything wider than that starts truncating on a 360px screen,
 * which is the width this has to survive.
 */
export function RecordFields({
  items,
  columns = 2,
}: {
  items: { label: string; value: React.ReactNode }[];
  columns?: 2 | 3;
}) {
  const shown = items.filter((item) => item.value !== null && item.value !== undefined);
  if (shown.length === 0) return null;

  return (
    <dl
      className={cn(
        "mt-3 grid gap-x-3 gap-y-2.5",
        columns === 3 ? "grid-cols-3" : "grid-cols-2",
      )}
    >
      {shown.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-[0.65rem] font-semibold tracking-wider text-gold/70 uppercase">
            {item.label}
          </dt>
          <dd className="mt-0.5 truncate text-sm text-cream">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The row's buttons. Full-width and side by side, because a 28px icon button
 * at the end of a table row is not a target a thumb can hit.
 */
export function RecordCardActions({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="mt-3 flex items-center gap-2 border-t border-line-soft pt-3 [&>*]:flex-1">
      {children}
    </div>
  );
}
