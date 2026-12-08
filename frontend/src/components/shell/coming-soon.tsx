import { PageHeader } from "./page-header";

/**
 * Honest placeholder for a screen that is not built yet. It names the page so
 * navigation reads correctly, rather than showing a blank route or a 404.
 */
export function ComingSoon({
  title,
  subtitle,
  note,
}: {
  title: string;
  subtitle?: string;
  note?: string;
}) {
  return (
    <div className="px-6 py-7 md:px-8">
      <PageHeader title={title} subtitle={subtitle} />
      <div className="rounded-xl border border-dashed border-line px-6 py-16 text-center">
        <p className="text-[0.95rem] font-medium text-cream">Not built yet</p>
        <p className="mx-auto mt-2 max-w-md text-sm text-dim">
          {note ?? "This screen is next in the build order."}
        </p>
      </div>
    </div>
  );
}
