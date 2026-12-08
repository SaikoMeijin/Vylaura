"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useMe } from "@/hooks/use-me";
import { isApiError } from "@/lib/api/errors";
import { supabase } from "@/lib/supabase/client";
import { VylauraMark } from "@/components/vylaura-mark";

/**
 * Shown when Google verified the person but the API refused them: a valid
 * login with no app_user row is 403 NOT_INVITED.
 *
 * This deliberately re-runs /auth/me rather than reading a message passed
 * through the URL - so if an admin adds their account while this screen is
 * open, a refresh lets them straight in instead of stranding them here.
 */
export default function AccessDeniedPage() {
  const router = useRouter();
  const { data: me, error, isLoading } = useMe();

  useEffect(() => {
    if (me) router.replace("/");
    // Reached directly by a Vylaura administrator, who has no salon account by
    // design. This screen would tell them to ask an owner for an invite that
    // must never be issued.
    else if (isApiError(error) && error.code === "PLATFORM_ONLY") {
      router.replace("/platform");
    }
  }, [me, error, router]);

  const message =
    isApiError(error) && error.code === "NOT_INVITED"
      ? error.message
      : "Access denied. Contact your admin.";

  async function signOut() {
    await supabase().auth.signOut();
    router.replace("/login");
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-5">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-card px-8 py-10 text-center">
        <VylauraMark className="mx-auto h-12 w-12 opacity-40" />

        <h1 className="mt-6 font-display text-3xl font-semibold text-cream">
          Access denied
        </h1>

        {/* The API writes this message for a person to read. Show it as-is. */}
        <p className="mt-3 text-sm leading-relaxed text-dim">
          {isLoading ? "Checking your access…" : message}
        </p>

        <p className="mt-5 text-xs leading-relaxed text-dim">
          Your Google account signed in successfully, but it has not been added
          to this salon. An owner needs to invite it first.
        </p>

        <button
          type="button"
          onClick={signOut}
          className="mt-7 w-full rounded-lg border border-line px-4 py-3 text-sm font-medium text-cream transition-colors hover:border-gold/60 hover:bg-card-hover"
        >
          Sign in with a different account
        </button>
      </div>
    </main>
  );
}
