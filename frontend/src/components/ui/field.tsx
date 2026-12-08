import { cn } from "@/lib/cn";

export function Input({
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "w-full rounded-lg border border-line bg-bg px-3.5 py-2.5 text-cream placeholder:text-dim/70",
        "focus:border-gold/60 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-gold",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function Select({
  className,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "w-full rounded-lg border border-line bg-bg px-3 py-2.5 text-cream",
        "focus:border-gold/60 focus:outline-none focus-visible:outline-2 focus-visible:outline-gold",
        className,
      )}
      {...props}
    />
  );
}

export function Label({
  className,
  ...props
}: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn("block text-xs font-medium text-dim", className)}
      {...props}
    />
  );
}

/** Two-option toggle. Used for gender and payment method. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  name,
}: {
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  name: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={name}
      className="inline-flex rounded-lg border border-line p-1"
    >
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          onClick={() => onChange(opt.value)}
          className={cn(
            "rounded-md px-4 py-2 text-sm font-medium transition-colors",
            value === opt.value
              ? "bg-gold text-[#1a1a1a]"
              : "text-dim hover:text-cream",
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
