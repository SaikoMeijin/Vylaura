"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Mail } from "lucide-react";

/**
 * A contact button that works whether or not the visitor has a mail app.
 *
 * A bare mailto: link does nothing at all on a computer with no default mail
 * client - the common case for anybody who uses Gmail in the browser, which is
 * most of the people this page is for. It looked like a broken button. So the
 * click opens a short menu instead: compose in Gmail, hand off to the mail app
 * for those who have one, or copy the address.
 */

export const CONTACT_EMAIL = "contact@vylaura.com";

export function ContactMenu({
  children,
  className,
  email = CONTACT_EMAIL,
  subject = "Vylaura demo request",
  align = "left",
  direction = "down",
}: {
  children: React.ReactNode;
  className: string;
  email?: string;
  subject?: string;
  align?: "left" | "center";
  /** "up" for buttons near the foot of the page, where there is no room below. */
  direction?: "down" | "up";
}) {
  const gmailHref = `https://mail.google.com/mail/?view=cm&fs=1&to=${email}&su=${encodeURIComponent(subject)}`;
  const mailtoHref = `mailto:${email}?subject=${encodeURIComponent(subject)}`;
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(email);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard refused (old browser, permissions). The address is printed
      // in the menu itself, so it can still be selected by hand.
    }
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={className}
      >
        {children}
      </button>

      {open && (
        <div
          role="menu"
          className={`absolute z-40 w-64 ${direction === "up" ? "bottom-full mb-2" : "top-full mt-2"} overflow-hidden rounded-xl border border-gold/30 bg-card text-left shadow-2xl ${
            align === "center" ? "left-1/2 -translate-x-1/2" : "left-0"
          }`}
        >
          <p className="border-b border-line-soft px-4 py-3 text-xs text-dim select-all">
            {email}
          </p>
          <a
            role="menuitem"
            href={gmailHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="flex items-center gap-3 px-4 py-3 text-sm text-cream hover:bg-card-hover hover:text-gold"
          >
            <Mail className="h-4 w-4" aria-hidden="true" />
            Open in Gmail
          </a>
          <a
            role="menuitem"
            href={mailtoHref}
            onClick={() => setOpen(false)}
            className="flex items-center gap-3 px-4 py-3 text-sm text-cream hover:bg-card-hover hover:text-gold"
          >
            <Mail className="h-4 w-4" aria-hidden="true" />
            Use my email app
          </a>
          <button
            type="button"
            role="menuitem"
            onClick={copy}
            className="flex w-full items-center gap-3 px-4 py-3 text-sm text-cream hover:bg-card-hover hover:text-gold"
          >
            {copied ? (
              <Check className="h-4 w-4 text-success" aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4" aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy email address"}
          </button>
        </div>
      )}
    </div>
  );
}
