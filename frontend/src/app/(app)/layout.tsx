"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useMe } from "@/hooks/use-me";
import { isApiError } from "@/lib/api/errors";
import { Sidebar } from "@/components/shell/sidebar";
import { MobileNav } from "@/components/shell/mobile-nav";
import { VylauraMark } from "@/components/vylaura-mark";
import { FranchiseMark } from "@/components/franchise-mark";
import { ErrorState } from "@/components/ui/states";
import { BranchScopeProvider } from "@/lib/branch-scope";
import { TermsGate } from "@/components/legal/terms-gate";

/**
 * The guarded shell.
 *
 * Middleware already turned away anyone with no Supabase session, so the only
 * failures that reach here are ones only the API can decide: a valid Google
 * login with no app_user row (NOT_INVITED), and an expired token.
 */
export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { data: me, error, isLoading, refetch } = useMe();

  useEffect(() => {
    if (!isApiError(error)) return;
    if (error.code === "PLATFORM_ONLY") router.replace("/platform");
    else if (error.code === "NOT_INVITED") router.replace("/access-denied");
    else if (error.code === "UNAUTHENTICATED") router.replace("/login");
  }, [error, router]);

  if (isLoading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4">
        <VylauraMark className="h-11 w-11 animate-pulse" />
        <p className="text-sm text-dim">Loading your salon…</p>
      </div>
    );
  }

  // NOT_INVITED and UNAUTHENTICATED are already navigating away; anything else
  // is a real failure the user can retry.
  if (error || !me) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <ErrorState error={error} onRetry={() => refetch()} />
      </div>
    );
  }

  /*
   * The acceptance step sits INSIDE the authenticated shell and OUTSIDE the
   * branch scope: it needs a known user to ask, and it must not depend on a
   * branch having been chosen. It renders the app untouched for everyone who
   * is not a Super Owner with an outstanding acceptance.
   */
  return (
    <TermsGate>
    <BranchScopeProvider>
      {/*
        * On desktop the shell is EXACTLY one viewport tall and does not scroll
        * itself; the sidebar and the content pane each scroll internally.
        *
        * It used to be `min-h-dvh` alone, so the whole page grew with the
        * content and the sidebar grew with it - which meant the sidebar's own
        * `overflow-y-auto` never engaged and everything below the nav list,
        * the BRANCH SWITCHER included, was pushed off the bottom of the
        * screen. It fit at fourteen nav items and broke at fifteen.
        *
        * Phones keep `min-h-dvh` and normal page scrolling: there navigation
        * is a fixed bottom tab bar outside this box, so none of this applies.
        */}
      <div className="flex min-h-dvh md:h-dvh md:overflow-hidden">
      {/* Tablet and up. The counter tablet sits at 768px, which this clears. */}
      <div className="hidden md:block">
        <Sidebar me={me} />
      </div>

      <div className="flex min-w-0 flex-1 flex-col md:h-dvh md:overflow-hidden">
        {/*
          * The phone's top bar is now branding ONLY - no hamburger.
          *
          * Navigation moved to the fixed bottom tab bar, where a thumb can
          * reach it. Sticky rather than fixed so it scrolls away and gives
          * the list back its vertical space, then returns on the way up.
          */}
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-line-soft bg-bg px-4 py-3 md:hidden">
          <FranchiseMark
            name={me.franchise.name}
            logoUrl={me.branch?.logoUrl}
            className="h-7 w-7"
          />
          <span className="min-w-0 truncate font-display text-xl font-semibold text-gold">
            {me.franchise.name}
          </span>
        </header>

        {/*
          * The content pane is what scrolls now, not the document.
          *
          * pb-tabbar on phones reserves the height of the bottom bar, so the
          * last row of every list clears it. Dropped at md, where there is no
          * bar and the padding would be dead space.
          */}
        <main className="min-w-0 flex-1 pb-tabbar md:overflow-y-auto">
          {children}
        </main>
        </div>

      <MobileNav me={me} />
      </div>
    </BranchScopeProvider>
    </TermsGate>
  );
}
