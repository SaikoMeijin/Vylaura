"use client";

import { useEffect } from "react";
import Link from "next/link";
import { LogOut, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { usePlatformMe } from "@/hooks/use-platform";
import { supabase } from "@/lib/supabase/client";
import { isApiError } from "@/lib/api/errors";
import { VylauraMark } from "@/components/vylaura-mark";
import { ErrorState } from "@/components/ui/states";

/**
 * Vylaura's own administration shell.
 *
 * A SEPARATE ROUTE GROUP FROM THE SALON APP, and necessarily so. The `(app)`
 * layout calls `/auth/me`, which requires a row in `app_user` - a franchise
 * account. A platform administrator has no franchise, so that layout would send
 * them to the access-denied page before they saw anything.
 *
 * Nothing here shows a salon's data. Counts, configuration, and the accounts
 * Vylaura itself created.
 */
export default function PlatformLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { data: me, error, isLoading, refetch } = usePlatformMe();

  useEffect(() => {
    if (!isApiError(error)) return;
    if (error.code === "UNAUTHENTICATED") router.replace("/login");
  }, [error, router]);

  if (isLoading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4">
        <VylauraMark className="h-11 w-11 animate-pulse" />
        <p className="text-sm text-dim">Checking your access…</p>
      </div>
    );
  }

  /*
   * A salon account reaching this URL gets the same flat refusal the API gives
   * it. Telling them these routes exist and that they are not permitted would
   * confirm both.
   */
  if (error || !me) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <div className="w-full max-w-md">
          <ErrorState error={error} onRetry={() => refetch()} />
          <p className="mt-4 text-center text-sm text-dim">
            This area is for Vylaura staff.{" "}
            <button
              type="button"
              className="text-gold underline-offset-4 hover:underline"
              onClick={() => router.replace("/dashboard")}
            >
              Back to your salon
            </button>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-bg">
      <header className="border-b border-line px-5 py-4 md:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <VylauraMark className="h-8 w-8" />
            <div>
              <Link
                href="/platform"
                className="text-sm font-semibold text-cream hover:text-gold"
              >
                Vylaura Platform
              </Link>
              <p className="text-xs text-dim">{me.email}</p>
            </div>
          </div>

          <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-dim">
            <div className="flex items-baseline gap-1.5">
              <dt>Salons</dt>
              <dd className="tabular text-sm font-medium text-cream">
                {me.totals.franchises}
              </dd>
            </div>
            <div className="flex items-baseline gap-1.5">
              <dt>Branches</dt>
              <dd className="tabular text-sm font-medium text-cream">
                {me.totals.branches}
              </dd>
            </div>
            <div className="flex items-baseline gap-1.5">
              <dt>People</dt>
              <dd className="tabular text-sm font-medium text-cream">
                {me.totals.users}
              </dd>
            </div>
            {me.totals.suspended > 0 && (
              <div className="flex items-baseline gap-1.5">
                <dt className="text-error">Suspended</dt>
                <dd className="tabular text-sm font-medium text-error">
                  {me.totals.suspended}
                </dd>
              </div>
            )}
          </dl>

          {/*
           * SIGNING OUT HAS TO BE HERE. This shell has no sidebar, so without
           * it the only way off a platform account was clearing the browser
           * session by hand. Administrators is here for the same reason: the
           * accounts that can open salons and lift suspensions were reachable
           * only by typing the URL.
           */}
          <div className="flex items-center gap-1">
            <Link
              href="/platform/admins"
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-dim hover:bg-card-hover hover:text-cream"
            >
              <Users className="h-4 w-4" />
              Administrators
            </Link>
            <button
              type="button"
              onClick={async () => {
                await supabase().auth.signOut();
                router.replace("/login");
              }}
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-dim hover:bg-card-hover hover:text-cream"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl">{children}</main>
    </div>
  );
}
