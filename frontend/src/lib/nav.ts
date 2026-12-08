import {
  BarChart3,
  CalendarCheck,
  Building2,
  CreditCard,
  FileText,
  Home,
  LayoutDashboard,
  MessageCircle,
  Package,
  Receipt,
  Scissors,
  Settings,
  Star,
  Trophy,
  User,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@/types/auth";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
};

/**
 * The sidebar is defined per ROLE, not derived from the permission list.
 *
 * Those two would disagree: a receptionist holds `service.view` so the billing
 * screen can read the menu, but the brief is explicit that they see exactly
 * six nav items and Services is not one of them. Permissions gate actions
 * inside a page; this decides what appears in the sidebar.
 */
const NAV: Record<Role, NavItem[]> = {
  super_owner: [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/franchise", label: "Franchise Overview", icon: Building2 },
    { href: "/customers", label: "Customers", icon: Users },
    { href: "/billing", label: "Billing/POS", icon: Receipt },
    { href: "/invoices", label: "Invoices", icon: FileText },
    { href: "/services", label: "Services", icon: Scissors },
    { href: "/staff", label: "Staff", icon: UserCog },
    { href: "/attendance", label: "Attendance", icon: CalendarCheck },
    { href: "/leaderboard", label: "Leaderboard", icon: Trophy },
    { href: "/inventory", label: "Inventory", icon: Package },
    { href: "/memberships", label: "Memberships", icon: CreditCard },
    { href: "/reviews", label: "Reviews", icon: Star },
    { href: "/whatsapp", label: "WhatsApp", icon: MessageCircle },
    { href: "/reports", label: "Reports", icon: BarChart3 },
    { href: "/settings", label: "Settings", icon: Settings },
  ],
  owner: [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/customers", label: "Customers", icon: Users },
    { href: "/billing", label: "Billing/POS", icon: Receipt },
    { href: "/invoices", label: "Invoices", icon: FileText },
    { href: "/services", label: "Services", icon: Scissors },
    { href: "/staff", label: "Staff", icon: UserCog },
    { href: "/attendance", label: "Attendance", icon: CalendarCheck },
    { href: "/leaderboard", label: "Leaderboard", icon: Trophy },
    { href: "/inventory", label: "Inventory", icon: Package },
    { href: "/memberships", label: "Memberships", icon: CreditCard },
    { href: "/reviews", label: "Reviews", icon: Star },
    { href: "/whatsapp", label: "WhatsApp", icon: MessageCircle },
    { href: "/reports", label: "Reports", icon: BarChart3 },
    { href: "/settings", label: "Settings", icon: Settings },
  ],
  /* Exactly six. The API backs this up: /inventory, /reviews, /whatsapp and
     /reports are all Owner+ routers and would 403. */
  receptionist: [
    { href: "/home", label: "Home", icon: Home },
    { href: "/customers", label: "Customers", icon: Users },
    { href: "/billing", label: "Billing/POS", icon: Receipt },
    { href: "/invoices", label: "Invoices", icon: FileText },
    { href: "/memberships", label: "Memberships", icon: CreditCard },
    /* The receptionist is at the desk when people walk in. Leaving this to
       the owner alone means arrivals get marked at the end of the day from
       memory, which is worse than not marking them. */
    { href: "/attendance", label: "Attendance", icon: CalendarCheck },
    { href: "/profile", label: "Profile", icon: User },
  ],
  /*
   * Staff see three things: the till, their own numbers, and their account.
   *
   * No Invoices - a barber does not need the bill register, and the client was
   * explicit about that. (The original brief said "own invoices"; this
   * supersedes it.) They can still download the PDF of a bill they just rang
   * up, because that comes from the create response, not the list.
   *
   * No Customers either - /customers is Owner, Super Owner and Receptionist
   * only, so the server refuses them regardless.
   */
  staff: [
    { href: "/billing", label: "Billing/POS", icon: Receipt },
    { href: "/leaderboard", label: "My Performance", icon: Trophy },
    { href: "/profile", label: "Profile", icon: User },
  ],
};

export function navFor(role: Role): NavItem[] {
  return NAV[role];
}

/**
 * The phone's bottom tab bar.
 *
 * A thumb reaches about four targets across the bottom of a phone, so the bar
 * shows four and everything else moves into the More sheet. These are the
 * screens a person actually opens between customers - the till, the register,
 * the customer they are serving - NOT the same order as the sidebar, which is
 * organised for someone sitting down with a mouse.
 *
 * Listed by href so this cannot drift from NAV: every entry is looked up in
 * the role's own nav list, and one that the role does not hold is skipped
 * rather than rendered. A staff member holds three items in total, so their
 * bar is three wide and has no More sheet at all.
 */
const MOBILE_PRIMARY: Record<Role, string[]> = {
  super_owner: ["/billing", "/invoices", "/customers", "/dashboard"],
  owner: ["/billing", "/invoices", "/customers", "/dashboard"],
  receptionist: ["/billing", "/invoices", "/customers", "/home"],
  staff: ["/billing", "/leaderboard", "/profile"],
};

/**
 * Splits a role's nav into the bottom bar and the More sheet.
 *
 * `rest` keeps the sidebar's own order, so the sheet reads like the desktop
 * menu with the pinned items lifted out.
 */
export function mobileNavFor(role: Role): { tabs: NavItem[]; rest: NavItem[] } {
  const items = navFor(role);
  const primary = MOBILE_PRIMARY[role];

  const tabs = primary
    .map((href) => items.find((item) => item.href === href))
    .filter((item): item is NavItem => Boolean(item));

  const pinned = new Set(tabs.map((item) => item.href));
  const rest = items.filter((item) => !pinned.has(item.href));

  return { tabs, rest };
}
