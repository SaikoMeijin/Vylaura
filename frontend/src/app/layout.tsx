import type { Metadata, Viewport } from "next";
import { Manrope, Cormorant_Garamond, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";

/* Manrope for the whole UI: highly legible at small sizes and has real tabular
   figures, which every money column depends on. */
const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin"],
  display: "swap",
});

/* Reserved for the wordmark and page titles only. A serif anywhere near the
   billing table would cost legibility for nothing. */
const cormorant = Cormorant_Garamond({
  variable: "--font-cormorant",
  weight: ["400", "600", "700"],
  subsets: ["latin"],
  display: "swap",
});

/* Invoice numbers and IDs, where character-by-character comparison matters. */
const jetbrains = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
  display: "swap",
});

const SITE_URL = "https://www.vylaura.com";
const SITE_TITLE = "Vylaura | Salon & Franchise Management Software";
const SITE_DESCRIPTION =
  "Run every branch of your salon from one screen: billing, memberships, staff commission, inventory, attendance and reports.";

/* What Google shows for the domain. The heading comes from `title`, the grey
   text under it from `description`, and the name above the URL from the
   WebSite structured data in the body. No template: the legal pages already
   set complete titles of their own and a template would double the suffix. */
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  applicationName: "Vylaura",
  openGraph: {
    type: "website",
    siteName: "Vylaura",
    url: SITE_URL,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [{ url: "/vylaura-logo.png" }],
  },
};

const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "Vylaura",
  alternateName: "vylaura.com",
  url: `${SITE_URL}/`,
};

/*
 * Phone viewport.
 *
 * `viewportFit: "cover"` lets the layout paint under the notch and the home
 * indicator, which is what makes the bottom tab bar sit flush with the bottom
 * of the screen instead of floating above a white strip. It is only safe
 * BECAUSE the bar pads itself with env(safe-area-inset-bottom) - see
 * .pb-safe in globals.css. Do not set one without the other.
 *
 * `maximumScale` is deliberately absent. Locking zoom is an accessibility
 * failure and Safari ignores it anyway.
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#000000",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body
        className={`${manrope.variable} ${cormorant.variable} ${jetbrains.variable} antialiased`}
      >
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }}
        />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
