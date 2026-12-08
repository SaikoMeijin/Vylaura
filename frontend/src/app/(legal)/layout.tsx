import Link from "next/link";
import { VylauraMark } from "@/components/vylaura-mark";

/**
 * A shell of its own, deliberately NOT the app shell.
 *
 * `(app)/layout.tsx` calls `/auth/me` and renders a sidebar for a signed-in
 * user. These pages must render for somebody with no session at all - Google's
 * OAuth reviewer among them - so they get their own minimal frame and touch
 * neither the API nor Supabase.
 */
export default function LegalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh bg-bg">
      <header className="border-b border-line-soft">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-5 py-5">
          <Link href="/login" className="flex items-center gap-2.5">
            <VylauraMark className="h-7 w-7" />
            <span className="font-display text-xl font-semibold tracking-wide text-cream">
              Vylaura
            </span>
          </Link>
          <nav className="flex items-center gap-5 text-sm">
            <Link href="/privacy" className="text-dim hover:text-cream">
              Privacy
            </Link>
            <Link href="/terms" className="text-dim hover:text-cream">
              Terms
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-5 py-12">{children}</main>

      {/*
        A bordered control rather than a bare text link. This is the only way
        out of these pages - they sit outside the app shell and have no
        sidebar - so it has to read as a button at a glance.
      */}
      <footer className="border-t border-line-soft">
        <div className="mx-auto max-w-3xl px-5 py-8">
          <Link
            href="/login"
            className="inline-flex items-center gap-2 rounded-lg border border-gold/40 px-4 py-2.5 text-sm font-medium text-cream transition-colors hover:border-gold hover:bg-gold-wash"
          >
            <span aria-hidden="true">&larr;</span>
            Back to sign in
          </Link>
        </div>
      </footer>
    </div>
  );
}
