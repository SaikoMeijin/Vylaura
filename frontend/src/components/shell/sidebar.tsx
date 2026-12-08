"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { cn } from "@/lib/cn";
import { navFor } from "@/lib/nav";
import { supabase } from "@/lib/supabase/client";
import { FranchiseMark } from "@/components/franchise-mark";
import { BranchSwitcher } from "./branch-switcher";
import type { Me, Role } from "@/types/auth";

const ROLE_LABEL: Record<Role, string> = {
  super_owner: "Super Owner",
  owner: "Owner",
  receptionist: "Receptionist",
  staff: "Staff",
};

export function Sidebar({ me }: { me: Me }) {
  const pathname = usePathname();
  const items = navFor(me.role);

  async function signOut() {
    await supabase().auth.signOut();
    window.location.href = "/login";
  }

  return (
    /*
     * h-dvh, NOT h-full, and sticky.
     *
     * The shell around this is `min-h-dvh`, which grows with the page - so
     * `h-full` resolved to the nav's own content height and the `overflow-y-auto`
     * on the list below never engaged. The nav simply grew past the viewport
     * and everything under the list, the BRANCH SWITCHER included, went below
     * the fold. It fit at fourteen nav items and broke silently at fifteen.
     *
     * Pinning the height to the viewport is what makes the list scroll and
     * keeps the switcher and the sign-out block on screen at any item count.
     */
    <nav className="sticky top-0 flex h-dvh w-60 shrink-0 flex-col border-r border-line-soft bg-sidebar">
      {/* The client's brand, not the product's. A receptionist at Hair Adda
          should see Hair Adda. */}
      <div className="flex items-center gap-2.5 px-5 py-5">
        <FranchiseMark
          name={me.franchise.name}
          logoUrl={me.branch?.logoUrl}
          className="h-8 w-8"
        />
        <span className="min-w-0 truncate font-display text-2xl font-semibold tracking-wide text-gold">
          {me.franchise.name}
        </span>
      </div>

      <ul className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
        {items.map(({ href, label, icon: Icon }) => {
          /* Exact match, or a nested route like /customers/<id>. Guarding the
             prefix with "/" stops /invoices matching /invoices-archive. */
          const active =
            pathname === href || pathname.startsWith(`${href}/`);

          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors",
                  // Active is gold, everything else is white - not grey.
                  active
                    ? "bg-gold-wash font-medium text-gold"
                    : "text-cream hover:bg-card-hover hover:text-gold",
                )}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>

      <BranchSwitcher />

      <div className="border-t border-line-soft px-3 py-3">
        <div className="px-2 pb-2.5">
          <p className="truncate text-sm font-medium text-cream">{me.name}</p>
          <p className="truncate text-xs text-dim">
            {ROLE_LABEL[me.role]}
            {me.branch && ` · ${me.branch.code}`}
          </p>
        </div>
        <button
          type="button"
          onClick={signOut}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-dim transition-colors hover:bg-card-hover hover:text-cream"
        >
          <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
          Sign out
        </button>
      </div>
    </nav>
  );
}
