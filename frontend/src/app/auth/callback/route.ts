import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Where Google sends the user back to. Exchanges the one-time code for a
 * session cookie, then hands off to the root route, which routes by role.
 *
 * Reaching here successfully only means Google verified who they are. Whether
 * they are allowed into this salon is decided by GET /auth/me.
 */
export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const { searchParams } = requestUrl;
  const code = searchParams.get("code");
  const origin = resolveOrigin(request, requestUrl);

  if (!code) {
    return NextResponse.redirect(`${origin}/login?error=missing_code`);
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    return NextResponse.redirect(`${origin}/login?error=exchange_failed`);
  }

  return NextResponse.redirect(origin);
}

/**
 * The origin to send the browser back to.
 *
 * `new URL(request.url).origin` is WRONG under `next dev` whenever the page
 * was opened on anything but localhost: Next reports the server's own address
 * rather than the Host the browser actually asked for. Opening the app on a
 * phone at http://192.168.0.100:3000 therefore completed the sign-in and then
 * redirected to http://localhost:3000 - which, on a phone, is the phone. The
 * symptom is a refused connection straight after a successful Google sign-in,
 * and it looks exactly like a misconfigured redirect URL, which is what makes
 * it worth a comment this long.
 *
 * DEVELOPMENT ONLY. There it trusts the Host header, because in dev the only
 * thing setting it is the browser you are testing from.
 *
 * Production is deliberately left on request.url. A deployed app sits behind a
 * proxy, where Host and X-Forwarded-Host are attacker-controllable and
 * trusting them turns this route into an open redirect - and where
 * request.url is already correct, so there is nothing to gain by it.
 */
function resolveOrigin(request: Request, requestUrl: URL): string {
  if (process.env.NODE_ENV !== "development") return requestUrl.origin;

  const host = request.headers.get("host");
  if (!host) return requestUrl.origin;

  return `${requestUrl.protocol}//${host}`;
}
