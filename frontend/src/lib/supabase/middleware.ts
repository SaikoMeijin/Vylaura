import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";

/**
 * Reachable without a session. Everything else bounces to /login.
 *
 * /privacy and /terms are here because Google will not publish an OAuth
 * consent screen unless the privacy policy is reachable from the page where
 * sign-in happens, and Meta asks for the same. Without them in this list the
 * reviewer follows the link from /login and lands back on /login.
 */
const PUBLIC_PATHS = [
  "/login",
  "/access-denied",
  "/auth/callback",
  "/privacy",
  "/terms",
  /* The addresses printed inside the documents themselves; both redirect. */
  "/privacy-policy",
  "/terms-of-service",
  /* Crawlers have no session. Redirected to /login, Google reads the login
     page's HTML as robots.txt and never finds the sitemap. */
  "/robots.txt",
  "/sitemap.xml",
  /* The public landing page. A signed-out visitor to "/" is rewritten here. */
  "/welcome",
];

/**
 * Refreshes the Supabase session cookie on every request and keeps signed-out
 * visitors off the app.
 *
 * This checks only whether a Supabase session EXISTS. It cannot check whether
 * the person is allowed in - that is the app_user lookup the API performs, and
 * a valid Google login with no invite still gets 403 NOT_INVITED. The app
 * shell handles that case once /auth/me answers.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // getUser() revalidates the token with Supabase. getSession() would trust
  // whatever is in the cookie, which is not safe to gate routing on.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some((p) => pathname.startsWith(p));

  /*
   * The bare domain is the public homepage for everyone who is not signed in,
   * which is what Meta's and Google's reviewers judge the business by. A
   * REWRITE, not a redirect, so the address bar still reads vylaura.com.
   * Signed-in users fall through to the app's own "/" as before.
   *
   * Cookies are copied across because getUser() may have refreshed them on
   * `response`, and a fresh NextResponse would silently drop them.
   */
  if (!user && pathname === "/") {
    const url = request.nextUrl.clone();
    url.pathname = "/welcome";
    const rewrite = NextResponse.rewrite(url);
    for (const cookie of response.cookies.getAll()) rewrite.cookies.set(cookie);
    return rewrite;
  }

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (user && pathname === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  return response;
}
