import type { MetadataRoute } from "next";

/* Only the signed-out pages are worth indexing; everything else redirects a
   crawler to /login anyway. Must stay in PUBLIC_PATHS in the middleware, or
   the crawler is redirected to the login page instead of reading this. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: "https://www.vylaura.com/sitemap.xml",
  };
}
