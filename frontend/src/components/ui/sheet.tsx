"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * A bottom sheet. The phone's answer to a modal.
 *
 * It slides up from the bottom edge, so its controls land under the thumb
 * rather than at the top of the screen where a centred dialog puts them. Used
 * for the More menu, filter panels and the billing summary.
 *
 * Behaviour matches <Modal> on purpose - Escape closes, focus moves in on
 * open and returns to the opener on close, the page behind cannot scroll -
 * so the two are interchangeable and a screen can use whichever fits the
 * viewport without a second set of rules to remember.
 *
 * PHONES ONLY. Nothing renders this above md; the desktop equivalent is
 * <Modal>. Rendering it on a wide screen would produce a full-width strip
 * pinned to the bottom of a 1400px monitor, which is not a design anyone
 * asked for.
 */
export function Sheet({
  title,
  onClose,
  children,
  /* Caps the sheet's height as a fraction of the viewport. A short menu
     should not become a full-screen takeover. */
  maxHeight = "85dvh",
  footer,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxHeight?: string;
  footer?: React.ReactNode;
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
      className="fixed inset-0 z-50 flex flex-col justify-end"
    >
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-black/70"
      />

      <div
        ref={panel}
        tabIndex={-1}
        style={{ maxHeight }}
        className={cn(
          "relative flex min-h-0 flex-col rounded-t-2xl border-t border-line bg-card outline-none",
          "animate-sheet-up",
        )}
      >
        {/* The grab handle. Purely a signal that this thing came from the
            bottom edge and goes back there - dragging is not wired up, the
            backdrop and the X are what close it. */}
        <div className="flex justify-center pt-2.5" aria-hidden="true">
          <div className="h-1 w-9 rounded-full bg-line" />
        </div>

        <div className="flex shrink-0 items-center justify-between px-5 py-3">
          <h2 className="text-base font-semibold text-cream">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-1.5 rounded-lg p-1.5 text-dim hover:bg-card-hover hover:text-cream"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* The body scrolls, the header and footer do not. Without this the
            whole sheet grows and the footer's action leaves the screen. */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
          {children}
        </div>

        {footer && (
          <div className="shrink-0 border-t border-line-soft px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
