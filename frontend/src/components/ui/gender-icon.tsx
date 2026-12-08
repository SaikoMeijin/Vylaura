import { cn } from "@/lib/cn";
import type { Gender } from "@/types/customer";

/**
 * One male icon, one female icon. No photos, no avatars, no initials circles -
 * the product deliberately stores nothing that could fill one.
 *
 * Drawn as simple figures rather than the Mars/Venus symbols: at 32px a
 * receptionist reads a silhouette far faster than a circle-and-arrow, and the
 * two shapes stay distinguishable without relying on colour alone.
 */
export function GenderIcon({
  gender,
  className,
}: {
  gender: Gender;
  className?: string;
}) {
  const label = gender === "male" ? "Male" : "Female";

  return (
    <span
      title={label}
      className={cn(
        "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
        gender === "male"
          ? "border-[#4a7fa8]/45 bg-[#132330] text-[#8fc4e8]"
          : "border-[#a86a90]/45 bg-[#2b1a26] text-[#eaa6c8]",
        className,
      )}
    >
      <span className="sr-only">{label}</span>

      {gender === "male" ? (
        <svg
          viewBox="0 0 24 24"
          className="h-[18px] w-[18px]"
          fill="currentColor"
          aria-hidden="true"
        >
          {/* Short hair, square shoulders. */}
          <path d="M12 3a4 4 0 0 1 4 4v1a4 4 0 0 1-8 0V7a4 4 0 0 1 4-4Z" />
          <path d="M8.2 6.4C8.9 5 10.3 4.2 12 4.2s3.1.8 3.8 2.2c-1.2-.5-2.4-.8-3.8-.8s-2.6.3-3.8.8Z" opacity="0.55" />
          <path d="M4 20.4c0-3.4 3.6-5.4 8-5.4s8 2 8 5.4a.6.6 0 0 1-.6.6H4.6a.6.6 0 0 1-.6-.6Z" />
        </svg>
      ) : (
        <svg
          viewBox="0 0 24 24"
          className="h-[18px] w-[18px]"
          fill="currentColor"
          aria-hidden="true"
        >
          {/* Longer hair falling past the jaw. */}
          <path d="M12 2.6c2.6 0 4.4 1.8 4.4 4.6 0 2.1-.5 3.7-1.3 4.8-.4.5-1 .2-1-.4V9.6c-2 0-4.3-.6-5.6-1.7-.5.9-.7 2-.7 3.1 0 .7-.7.9-1.1.4-.8-1.1-1.2-2.6-1.2-4.4C5.5 4.4 8.2 2.6 12 2.6Z" />
          <circle cx="12" cy="9.4" r="3.3" />
          <path d="M4 20.4c0-3.4 3.6-5.4 8-5.4s8 2 8 5.4a.6.6 0 0 1-.6.6H4.6a.6.6 0 0 1-.6-.6Z" />
        </svg>
      )}
    </span>
  );
}
