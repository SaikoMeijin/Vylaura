import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /**
   * The published legal documents link to /privacy-policy and
   * /terms-of-service, while the routes are /privacy and /terms. Those links
   * are inside text that is now binding on customers and that Google's OAuth
   * reviewer will click, so the addresses written in the documents have to
   * resolve rather than 404.
   *
   * Redirects rather than renaming the routes: /privacy and /terms are already
   * referenced from the login page and registered with Google, and a legal
   * document should not be the thing that dictates a URL scheme.
   */
  async redirects() {
    return [
      { source: "/privacy-policy", destination: "/privacy", permanent: true },
      { source: "/terms-of-service", destination: "/terms", permanent: true },
    ];
  },
};

export default nextConfig;
