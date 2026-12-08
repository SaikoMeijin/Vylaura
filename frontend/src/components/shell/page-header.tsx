export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    /*
     * The action drops to its own full-width row on a phone.
     *
     * `flex-wrap` alone put it beside a wrapped title at odd widths and left
     * it as a small target hugging the right edge. Stacking is unambiguous,
     * and `[&>*]:w-full` makes a primary button - New Bill, Add Product - span
     * the screen, which is the easiest thing on the page to hit.
     *
     * Everything here reverts at md: the desktop header is the original
     * single row with the action right-aligned.
     */
    <div className="flex flex-col gap-3 pb-5 md:flex-row md:flex-wrap md:items-end md:justify-between md:gap-4 md:pb-6">
      <div className="min-w-0 space-y-1">
        {/* Gold, as in the reference. The page title is the one piece of
            type that carries the brand on every screen.

            A step down at phone width: 4xl Cormorant wraps "Franchise
            Overview" onto two lines on a 390px screen and eats a fifth of
            the viewport before any content. */}
        <h1 className="font-display text-3xl font-semibold tracking-wide text-gold md:text-4xl">
          {title}
        </h1>
        {subtitle && <p className="text-sm text-dim">{subtitle}</p>}
      </div>
      {action && (
        <div className="[&>*]:w-full md:[&>*]:w-auto">{action}</div>
      )}
    </div>
  );
}
