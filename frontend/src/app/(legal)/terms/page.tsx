import type { Metadata } from "next";
import { LegalDocument, legalMetadata } from "../legal-document";

/**
 * Public. Reachable with no session - see PUBLIC_PATHS in
 * lib/supabase/middleware.ts, without which this redirects to /login and
 * Google's OAuth reviewer sees a sign-in wall instead of the policy.
 */
export async function generateMetadata(): Promise<Metadata> {
  return legalMetadata("terms");
}

export default function TermsPage() {
  return <LegalDocument slug="terms" />;
}
