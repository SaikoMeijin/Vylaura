"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut, MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/cn";
import { mobileNavFor } from "@/lib/nav";
import { supabase } from "@/lib/supabase/client";
import { Sheet } from "@/components/ui/sheet";
import { BranchSwitcher } from "./branch-switcher";
import type { Me, Role } from "@/types/auth";

const ROLE_LABEL: Record<Role, string> = {
  super_owner: "Super Owner",
  owner: "Owner",
  receptionist: "Receptionist",
  staff: "Staff",
};

/** Exact match, or a nested route like /customers/<id>. The trailing slash
 *  stops /invoices matching /invoices-archive. Same rule as the sidebar. */
function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * The phone's primary navigation: a fixed bottom tab bar.
 *
 * This replaces the hamburger drawer below md. A drawer costs two taps and
 * both of them are at the TOP of the screen, which is the part of a phone a
 * thumb cannot reach while holding it. A salon receptionist moves between the
 * till and the register dozens of times an hour, so that cost is paid over
 * and over.
 *
 * Renders nothing at md and up - the sidebar owns navigation there and this
 * component is not mounted.
 */
export function MobileNav({ me }: { me: Me }) {
  const pathname = usePathname();
  const { tabs, rest } = mobileNavFor(me.role);
  const [moreOpen, setMoreOpen] = useState(false);

  /* A role whose whole nav fits in the bar - staff, with three items - gets
     no More button and no sheet. */
  const hasMore = rest.length > 0;

  /* More lights up when the screen you are on lives inside it, so the bar
     never shows nothing selected. */
  const moreActive = rest.some((item) => isActive(pathname, item.href));

  async function signOut() {
    await supabase().auth.signOut();
    window.location.href = "/login";
  }

  return (
    <>
      <nav
        aria-label="Main"
        /*
         * Fixed, not sticky. The content pane scrolls under it, so the bar is
         * reachable at any scroll position without hunting for it.
         *
         * pb-safe keeps the labels above the iPhone home indicator; the
         * layout reserves matching space with .pb-tabbar so the last row of a
         * list is not hidden behind this.
         */
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line-soft bg-sidebar pb-safe md:hidden"
      >
        <ul className="flex items-stretch">
          {tabs.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <li key={href} className="min-w-0 flex-1">
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-16 flex-col items-center justify-center gap-1 px-1 transition-colors",
                    active ? "text-gold" : "text-dim",
                  )}
                >
                  <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                  {/* Labels are kept: an icon-only bar makes people guess,
                      and Invoices vs Billing is exactly the pair they would
                      guess wrong. Truncation handles "Franchise Overview". */}
                  <span className="w-full truncate text-center text-[0.6875rem] leading-none">
                    {label}
                  </span>
                </Link>
              </li>
            );
          })}

          {hasMore && (
            <li className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setMoreOpen(true)}
                aria-expanded={moreOpen}
                className={cn(
                  "flex h-16 w-full flex-col items-center justify-center gap-1 px-1 transition-colors",
                  moreActive ? "text-gold" : "text-dim",
                )}
              >
                <MoreHorizontal className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="text-[0.6875rem] leading-none">More</span>
              </button>
            </li>
          )}
        </ul>
      </nav>

      {moreOpen && (
        <Sheet title="Menu" onClose={() => setMoreOpen(false)}>
          <ul className="space-y-0.5">
            {rest.map(({ href, label, icon: Icon }) => {
              const active = isActive(pathname, href);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    onClick={() => setMoreOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-3 text-sm transition-colors",
                      active
                        ? "bg-gold-wash font-medium text-gold"
                        : "text-cream hover:bg-card-hover",
                    )}
                  >
                    <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>

          {/* The switcher and the account block live at the foot of the
              sidebar on desktop; the sheet is where they land on a phone.
              A Super Owner cannot change branch without this.

              Gated on the role rather than left to BranchSwitcher's own null
              return, which would still leave this divider drawn above nothing
              for the four roles out of five that never see the control. */}
          {me.role === "super_owner" && (
            <div className="mt-4 border-t border-line-soft pt-2">
              <BranchSwitcher />
            </div>
          )}

          <div className="mt-2 border-t border-line-soft pt-3">
            <div className="px-3 pb-2">
              <p className="truncate text-sm font-medium text-cream">{me.name}</p>
              <p className="truncate text-xs text-dim">
                {ROLE_LABEL[me.role]}
                {me.branch && ` · ${me.branch.code}`}
              </p>
            </div>
            <button
              type="button"
              onClick={signOut}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-sm text-dim transition-colors hover:bg-card-hover hover:text-cream"
            >
              <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
              Sign out
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
