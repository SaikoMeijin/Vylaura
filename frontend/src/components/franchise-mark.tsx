/**
 * The CLIENT's brand mark, shown throughout the app once someone is signed in.
 *
 * Vylaura is the product; a receptionist at Hair Adda should see Hair Adda, not
 * the name of the software. The logo comes from GET /auth/me, which every role
 * can call - reading it from GET /branches would have left receptionists and
 * staff with no branding, since that route is Owner+. Falls back to initials
 * until the client supplies artwork.
 */
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return (words[0]![0]! + words[1]![0]!).toUpperCase();
}

export function FranchiseMark({
  name,
  logoUrl,
  className = "h-8 w-8",
}: {
  name: string;
  /** me.branch.logoUrl - the same field the invoice PDF draws. */
  logoUrl?: string | null;
  className?: string;
}) {
  if (logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logoUrl}
        alt={name}
        className={`${className} shrink-0 object-contain`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${className} flex shrink-0 items-center justify-center rounded-full border border-gold/40 bg-gold-wash text-[0.7rem] font-semibold tracking-wide text-gold`}
    >
      {initials(name)}
    </span>
  );
}
