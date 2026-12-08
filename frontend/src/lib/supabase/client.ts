"use client";

import { createBrowserClient } from "@supabase/ssr";
import { env } from "@/lib/env";

/**
 * Supabase is used for AUTHENTICATION ONLY.
 *
 * Never call supabase.from(...) anywhere in this app. The project's Data API
 * is switched off and every table denies the anon key, so those calls would
 * fail - but more importantly they are the wrong architecture. All data goes
 * through the Express API, which is where tenant isolation is enforced.
 *
 * Single instance: createBrowserClient sets up auth state listeners and token
 * refresh, and a second instance means two of each fighting over the session.
 */
let client: ReturnType<typeof createBrowserClient> | undefined;

export function supabase() {
  client ??= createBrowserClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY);
  return client;
}
