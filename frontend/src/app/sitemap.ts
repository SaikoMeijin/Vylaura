import type { MetadataRoute } from "next";

/* The pages a signed-out visitor can actually see. Must stay in PUBLIC_PATHS
   in the middleware alongside robots.txt. */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://www.vylaura.com";
  return [
    { url: `${base}/`, priority: 1 },
    { url: `${base}/login`, priority: 0.5 },
    { url: `${base}/privacy`, priority: 0.3 },
    { url: `${base}/terms`, priority: 0.3 },
  ];
}
