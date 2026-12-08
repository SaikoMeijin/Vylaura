"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { VylauraMark } from "@/components/vylaura-mark";
import { GoogleIcon } from "@/components/google-icon";
import { GoldAmbience } from "@/components/gold-ambience";

/**
 * Google sign-in only. There is no password, no sign-up, and no phone OTP -
 * an account exists because an admin created it, and signing in with Google is
 * simply how you prove you are the person that account names.
 */
export function LoginForm() {
  const params = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(params.get("error") !== null);

  async function signIn() {
    setBusy(true);
    setFailed(false);

    const { error } = await supabase().auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        /*
         * ALWAYS OFFER THE ACCOUNT PICKER.
         *
         * Without this, Google silently reuses whichever account the browser
         * is already signed into and never asks. Signing out of Vylaura ends
         * the Vylaura session, not the Google one - so somebody who signs out
         * to hand the till to a colleague gets straight back into their OWN
         * account on the next tap, which defeats the only reason anyone signs
         * out on a shared salon device.
         *
         * This costs nothing to a normal return visit: it applies only when
         * the sign-in button is actually pressed, and somebody with a live
         * session never reaches this page - the middleware sends them to the
         * dashboard before it renders.
         */
        queryParams: { prompt: "select_account" },
      },
    });

    if (error) {
      setFailed(true);
      setBusy(false);
    }
    // On success the browser navigates to Google; nothing after this runs.
  }

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden px-5">
      <GoldAmbience />

      <div className="relative w-full max-w-sm">
        {/* Gold bloom sitting directly behind the card edge. */}
        <div
          aria-hidden="true"
          className="absolute -inset-px rounded-[1.15rem] opacity-70 blur-[2px]"
          style={{
            background:
              "linear-gradient(160deg, rgba(212,175,55,0.55) 0%, rgba(212,175,55,0.08) 35%, rgba(212,175,55,0) 60%, rgba(212,175,55,0.28) 100%)",
          }}
        />

        <div
          className="relative rounded-2xl border border-gold/25 px-8 py-11 backdrop-blur-sm"
          style={{
            background:
              "linear-gradient(165deg, rgba(43,40,34,0.94) 0%, rgba(30,29,26,0.96) 55%, rgba(23,22,20,0.97) 100%)",
            boxShadow:
              "0 0 60px -12px rgba(212,175,55,0.28), 0 24px 70px -20px rgba(0,0,0,0.9), inset 0 1px 0 rgba(245,240,232,0.06)",
          }}
        >
          <div className="flex flex-col items-center gap-6 text-center">
            <div className="relative">
              <div
                aria-hidden="true"
                className="absolute inset-0 -m-6 rounded-full opacity-60 blur-2xl"
                style={{
                  background:
                    "radial-gradient(circle, rgba(212,175,55,0.5) 0%, rgba(212,175,55,0) 70%)",
                }}
              />
              <VylauraMark className="relative h-[4.5rem] w-[4.5rem]" />
            </div>

            <div className="space-y-2">
              <h1 className="font-display text-[2.75rem] leading-none font-semibold tracking-wide text-cream">
                Vylaura
              </h1>
              {/* Hairline rule, wider than it is loud. */}
              <div
                aria-hidden="true"
                className="mx-auto h-px w-24"
                style={{
                  background:
                    "linear-gradient(90deg, rgba(212,175,55,0) 0%, rgba(212,175,55,0.75) 50%, rgba(212,175,55,0) 100%)",
                }}
              />
              <p className="pt-1 text-sm text-dim">
                Sign in to your salon dashboard
              </p>
            </div>
          </div>

          {failed && (
            <p
              role="alert"
              className="mt-7 rounded-lg border border-error/40 bg-error-wash px-3.5 py-2.5 text-sm text-cream"
            >
              Sign-in did not complete. Please try again.
            </p>
          )}

          <button
            type="button"
            onClick={signIn}
            disabled={busy}
            className="group mt-9 flex w-full items-center justify-center gap-3 rounded-lg border border-gold/30 px-4 py-3.5 text-[0.95rem] font-medium text-cream transition-all hover:border-gold/70 disabled:cursor-not-allowed disabled:opacity-60"
            style={{
              background:
                "linear-gradient(180deg, rgba(212,175,55,0.10) 0%, rgba(212,175,55,0.03) 100%)",
            }}
          >
            <GoogleIcon />
            {busy ? "Opening Google…" : "Continue with Google"}
          </button>

          {/*
            THIS IS THE LINK GOOGLE'S OAUTH VERIFICATION CHECKS FOR.
            It has to be on the page where sign-in actually happens, not only
            in a footer elsewhere, and both targets have to render with no
            session - see PUBLIC_PATHS in lib/supabase/middleware.ts.
          */}
          <p className="mt-6 text-center text-xs leading-relaxed text-dim">
            By continuing you agree to our{" "}
            <Link
              href="/terms"
              className="text-muted underline underline-offset-2 hover:text-gold"
            >
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link
              href="/privacy"
              className="text-muted underline underline-offset-2 hover:text-gold"
            >
              Privacy Policy
            </Link>
            .
          </p>

          <p className="mt-4 text-center text-xs leading-relaxed text-dim">
            Access is invite-only.
            <br />
            Contact your admin if you cannot get in.
          </p>
        </div>
      </div>
    </main>
  );
}
