"use client";

import Link from "next/link";
import { ShieldCheck, ExternalLink } from "lucide-react";
import { useAcceptTerms, useLegalStatus } from "@/hooks/use-legal";
import { VylauraMark } from "@/components/vylaura-mark";
import { isApiError } from "@/lib/api/errors";

/**
 * The acceptance step, shown to a Super Owner whose salon has not accepted the
 * versions currently in force.
 *
 * IT RENDERS NOTHING UNTIL THE STATUS IS KNOWN. Returning the app first and
 * swapping it for this screen a moment later would flash a legal wall at
 * somebody who accepted months ago, mid-sentence, while they were working.
 *
 * NOBODY EXCEPT A SUPER OWNER IS EVER BLOCKED. The server decides that and
 * returns it as `mustAccept`; a receptionist with a customer at the counter
 * sees false and carries straight on. Blocking them would buy no evidence -
 * they cannot bind the business - and would cost a real queue in a real salon.
 *
 * If the status request itself fails, the app is shown anyway. An acceptance
 * screen is not worth locking a salon out of its own till over a network blip.
 */
export function TermsGate({ children }: { children: React.ReactNode }) {
  const { data: status, isLoading, error } = useLegalStatus();
  const accept = useAcceptTerms();

  if (isLoading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4">
        <VylauraMark className="h-11 w-11 animate-pulse" />
        <p className="text-sm text-dim">Loading your salon…</p>
      </div>
    );
  }

  if (error || !status?.mustAccept) return <>{children}</>;

  const isRenewal = status.acceptedVersions !== null;

  return (
    <main className="flex min-h-dvh items-center justify-center px-5 py-10">
      <div className="w-full max-w-lg rounded-2xl border border-gold/25 bg-card p-5 md:p-8">
        <div className="flex flex-col items-center gap-4 text-center">
          <ShieldCheck className="h-9 w-9 text-gold" />
          <h1 className="font-display text-3xl font-semibold tracking-wide text-cream">
            {isRenewal ? "We have updated our terms" : "Before you begin"}
          </h1>
          <p className="text-sm leading-relaxed text-dim">
            {isRenewal
              ? "Our Terms of Service and Privacy Policy have changed since your salon last accepted them. Please review and accept the current versions."
              : "Please review and accept these on behalf of your salon. You are the only person who will be asked."}
          </p>
        </div>

        <div className="mt-7 space-y-2.5">
          {[
            { href: "/terms", label: "Terms of Service", version: status.required.terms },
            { href: "/privacy", label: "Privacy Policy", version: status.required.privacy },
          ].map((doc) => (
            <Link
              key={doc.href}
              href={doc.href}
              target="_blank"
              className="flex items-center justify-between rounded-lg border border-line px-4 py-3 transition-colors hover:border-gold/50 hover:bg-card-hover"
            >
              <span className="text-sm font-medium text-cream">{doc.label}</span>
              <span className="flex items-center gap-2 text-xs text-dim">
                Version {doc.version}
                <ExternalLink className="h-3.5 w-3.5" />
              </span>
            </Link>
          ))}
        </div>

        {/*
          Said plainly, before they click, rather than buried in the policy they
          are agreeing to. Somebody being asked to bind their business should
          know what is being written down about them.
        */}
        <div className="mt-6 rounded-lg border border-line-soft bg-bg px-4 py-3.5">
          <p className="text-xs leading-relaxed text-dim">
            Accepting records your name, your email address, the versions above,
            the date and time, and the IP address and browser you accepted from.
            This is kept as the salon&rsquo;s record of agreement and is not used
            for anything else.
          </p>
        </div>

        {accept.error != null && (
          <p role="alert" className="mt-5 rounded-lg border border-error/40 bg-error-wash px-3.5 py-2.5 text-sm text-cream">
            {isApiError(accept.error)
              ? accept.error.message
              : "That did not go through. Please try again."}
          </p>
        )}

        <button
          type="button"
          onClick={() => accept.mutate()}
          disabled={accept.isPending}
          className="mt-6 w-full rounded-lg border border-gold/40 bg-gold-wash px-4 py-3.5 text-[0.95rem] font-medium text-cream transition-colors hover:border-gold disabled:cursor-not-allowed disabled:opacity-60"
        >
          {accept.isPending ? "Recording…" : "I accept, on behalf of my salon"}
        </button>

        <p className="mt-4 text-center text-xs leading-relaxed text-dim">
          This covers everyone at your salon. You will only be asked again if
          these documents materially change.
        </p>
      </div>
    </main>
  );
}
