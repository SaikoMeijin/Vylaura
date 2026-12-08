"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LogIn } from "lucide-react";
import { VylauraMark } from "@/components/vylaura-mark";

const LINKS = [
  { href: "#features", label: "Features" },
  { href: "#commission", label: "Commission" },
  { href: "#franchise", label: "Franchise" },
  { href: "#getting-started", label: "Getting started" },
  { href: "#contact", label: "Contact" },
];

/**
 * Transparent over the hero, solid once the page has scrolled.
 *
 * "Sign in" is the gold primary action, on every screen size and at every
 * scroll position. Most visitors to the bare domain are existing customers
 * whose session has expired - before this page existed "/" sent them straight
 * to the login screen - so the way in must be the first thing they see.
 */
export function SiteNav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-500 ${
        scrolled || open
          ? "border-b border-line-soft bg-bg/90 backdrop-blur"
          : "border-b border-transparent"
      }`}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5" onClick={() => setOpen(false)}>
          <VylauraMark className="h-8 w-8" />
          <span className="font-display text-2xl font-semibold tracking-wide text-gold">
            Vylaura
          </span>
        </Link>

        <nav className="hidden items-center gap-7 text-sm lg:flex">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} className="text-cream transition-colors hover:text-gold">
              {l.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <Link
            href="/login"
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-gold px-4 text-sm font-semibold text-[#1a1a1a] transition-colors hover:bg-[#e0bd4a] sm:h-11 sm:px-5"
          >
            <LogIn className="h-4 w-4" aria-hidden="true" />
            Sign in
          </Link>
          <button
            type="button"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-line lg:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            <span className="relative block h-3 w-4">
              <span
                className="absolute left-0 h-px w-4 bg-cream transition-all duration-300"
                style={{ top: open ? "6px" : "0", transform: open ? "rotate(45deg)" : "none" }}
              />
              <span
                className="absolute left-0 top-[6px] h-px w-4 bg-cream transition-opacity duration-300"
                style={{ opacity: open ? 0 : 1 }}
              />
              <span
                className="absolute left-0 h-px w-4 bg-cream transition-all duration-300"
                style={{ top: open ? "6px" : "12px", transform: open ? "rotate(-45deg)" : "none" }}
              />
            </span>
          </button>
        </div>
      </div>

      {open && (
        <nav className="border-t border-line-soft px-4 pb-4 lg:hidden">
          {LINKS.map((l) => (
            <a
              key={l.href}
              href={l.href}
              onClick={() => setOpen(false)}
              className="block border-b border-line-soft py-3.5 text-cream"
            >
              {l.label}
            </a>
          ))}
        </nav>
      )}
    </header>
  );
}
