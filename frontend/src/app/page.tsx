"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useMe } from "@/hooks/use-me";
import { isApiError } from "@/lib/api/errors";
import { landingFor } from "@/lib/auth-routes";
import { VylauraMark } from "@/components/vylaura-mark";
import { Button } from "@/components/ui/button";

/**
 * Routes a signed-in user to the screen their role starts on.
 *
 * Two failures mean something specific and get diverted: no session at all,
 * and a valid Google login this salon has never heard of. EVERYTHING ELSE has
 * to surface as a real error - an earlier version handled only those two and
 * sat on "Signing you in..." forever whenever the API was unreachable, which
 * is indistinguishable from a hung app.
 */
export default function RootPage() {
  const router = useRouter();
  const { data: me, error, isLoading, refetch } = useMe();

  useEffect(() => {
    if (me) {
      router.replace(landingFor(me.role));
      return;
    }
    if (!isApiError(error)) return;

    // A Vylaura administrator has no salon to land in. Send them to theirs.
    if (error.code === "PLATFORM_ONLY") router.replace("/platform");
    else if (error.code === "NOT_INVITED") router.replace("/access-denied");
    else if (error.code === "UNAUTHENTICATED") router.replace("/login");
  }, [me, error, router]);

  const diverting =
    isApiError(error) &&
    (error.code === "NOT_INVITED" ||
      error.code === "PLATFORM_ONLY" ||
      error.code === "UNAUTHENTICATED");

  if (isLoading || me || diverting) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4">
        <VylauraMark className="h-12 w-12 animate-pulse" />
        <p className="text-sm text-dim">Signing you in…</p>
      </main>
    );
  }

  const message = isApiError(error)
    ? error.message
    : "Something went wrong signing you in.";

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <VylauraMark className="h-12 w-12 opacity-40" />

      <p className="max-w-md text-[0.95rem] text-cream">{message}</p>

      {/*
        TWO AUDIENCES, AND THEY MUST NOT SEE THE SAME TEXT.

        In development a CORS or connection failure is invisible unless we spell
        it out, and the port numbers save real time.

        In production the reader is a salon owner or a receptionist with a
        customer at the counter. Telling them to check that "the backend is
        running on port 4000" and to compare origins against CORS_ORIGIN is
        both meaningless and alarming - it reads like the software is broken and
        half-built. This block was ungated and shipped that text to production,
        which is where it was found.

        NODE_ENV is inlined by Next at build time, so the dev copy is not merely
        hidden in production - it is not in the bundle at all.
      */}
      {isApiError(error) && error.code === "NETWORK" && (
        process.env.NODE_ENV === "production" ? (
          <p className="max-w-md text-xs leading-relaxed text-dim">
            This is usually brief - the service may be restarting after an
            update. Wait a moment and try again. Nothing you were working on has
            been lost. If it keeps happening, contact contact@vylaura.com.
          </p>
        ) : (
          <p className="max-w-md text-xs leading-relaxed text-dim">
            The app could not reach the API. Check that the backend is running on
            port 4000, and that this page is open on the exact origin the backend
            allows in CORS_ORIGIN. It must be <span className="font-mono">localhost:3000</span>,
            not 3001.
          </p>
        )
      )}

      <Button className="mt-1" onClick={() => refetch()}>
        Try again
      </Button>
    </main>
  );
}
