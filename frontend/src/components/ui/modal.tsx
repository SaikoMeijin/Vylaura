"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";

/**
 * A plain modal. Escape closes it, focus moves inside on open and returns to
 * whatever opened it on close, and the body cannot scroll behind it.
 *
 * On a phone it presents as a bottom sheet instead: anchored to the bottom
 * edge, full width, square along the bottom. A centred card with a max-width
 * left gutters down both sides of a 390px screen and put the Save button in
 * the middle of the display, out of thumb reach - and because every dialog in
 * this app is a form, that button is the whole point of opening it.
 *
 * The desktop presentation is unchanged: centred, max-w-md or max-w-2xl, with
 * a page-level scroll. Only the phone branch is new.
 */
export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);

  /*
   * MOUNT AND UNMOUNT ONLY. The empty dependency list is load-bearing.
   *
   * This used to depend on [onClose]. Every caller passes an inline arrow, so
   * onClose is a new function on every parent render, so the effect tore down
   * and re-ran on every render - and re-running it calls panel.focus(), which
   * pulls focus OFF whatever the user is typing in.
   *
   * That is invisible until a field's state lives in the parent. The billing
   * split amounts do: each keystroke re-rendered the page, which re-ran this,
   * which stole focus back to the panel. Typing "100" into Cash left "1".
   */
  useEffect(() => {
    opener.current = document.activeElement;
    panel.current?.focus();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
      (opener.current as HTMLElement | null)?.focus?.();
    };
  }, []);

  /* Escape is separate, because it genuinely does need the latest onClose -
     and re-binding a key listener costs nothing and touches no focus. */
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto md:items-start md:px-5 md:py-10"
    >
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="fixed inset-0 bg-black/70"
      />

      <div
        ref={panel}
        tabIndex={-1}
        className={`relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-line bg-card outline-none md:max-h-none md:rounded-xl ${
          wide ? "md:max-w-2xl" : "md:max-w-md"
        }`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-line-soft px-5 py-4">
          <h2 className="text-base font-semibold text-cream">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-dim hover:bg-card-hover hover:text-cream"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/*
          * The BODY scrolls on a phone, not the backdrop.
          *
          * A sheet pinned to the bottom edge cannot also grow past the top of
          * the screen, so a long form - the staff dialog, the service dialog -
          * needs its own scroller or its last fields are unreachable. At md
          * this reverts to the original behaviour: the panel grows and the
          * page scrolls around it.
          *
          * The bottom padding clears the home indicator.
          */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] md:overflow-visible md:pb-5">
          {children}
        </div>
      </div>
    </div>
  );
}
