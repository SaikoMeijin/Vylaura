/**
 * The only three environment variables this app may read.
 *
 * They are referenced as full literals because Next.js inlines NEXT_PUBLIC_*
 * at build time by static substitution - process.env[someVariable] would
 * silently produce undefined in the browser bundle.
 *
 * There is deliberately no entry for a service-role key. That key bypasses
 * every database protection and must never exist in this repo in any form.
 */
function required(value: string | undefined, name: string): string {
  if (!value) {
    throw new Error(
      `Missing ${name}. Add it to .env.local and restart the dev server.`,
    );
  }
  return value;
}

export const env = {
  SUPABASE_URL: required(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    "NEXT_PUBLIC_SUPABASE_URL",
  ),
  SUPABASE_ANON_KEY: required(
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  ),
  API_BASE_URL: required(
    process.env.NEXT_PUBLIC_API_BASE_URL,
    "NEXT_PUBLIC_API_BASE_URL",
  ),
} as const;
