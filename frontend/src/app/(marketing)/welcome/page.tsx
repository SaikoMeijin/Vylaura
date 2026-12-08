import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Building2,
  CalendarCheck,
  ChartColumn,
  Crown,
  DatabaseBackup,
  FileSpreadsheet,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Package,
  Receipt,
  ShieldCheck,
  Star,
  Upload,
  Users,
} from "lucide-react";
import { GoldAmbience } from "@/components/gold-ambience";
import { VylauraMark } from "@/components/vylaura-mark";
import { BranchBoard } from "@/components/marketing/branch-board";
import { CommissionDemo } from "@/components/marketing/commission-demo";
import { CONTACT_EMAIL, ContactMenu } from "@/components/marketing/contact-menu";
import { LiveBill } from "@/components/marketing/live-bill";
import { Reveal, SpotlightCard } from "@/components/marketing/motion";
import { SiteNav } from "@/components/marketing/site-nav";
import { StatStrip } from "@/components/marketing/stat-strip";

/**
 * The public face of www.vylaura.com.
 *
 * A signed-out visitor to "/" is REWRITTEN here by the middleware, so the URL
 * stays the bare domain; a signed-in one never sees it and lands on their
 * dashboard as before. It exists because Meta's business verification and
 * Google's OAuth review both judge the business by its homepage - its name,
 * what it does, how to reach it, and links to the privacy policy and terms -
 * and a sign-in wall answers none of that.
 *
 * Rules for anything added here:
 *   - Plain, factual wording. No slogans.
 *   - Only claim what the product does TODAY. WhatsApp and Google reviews are
 *     built but switched off pending verification, and say so.
 *   - Sample figures follow the real pricing rules, and tips stay out of them:
 *     a tip is the customer's choice, not part of a bill.
 *   - The legal name, CIN and registered office must match the registration
 *     documents exactly. Meta compares them.
 */

export const metadata: Metadata = {
  title: "Vylaura | Salon & Franchise Management Software",
  description:
    "Billing, memberships, staff commission, inventory, attendance and reports for salons and salon franchises.",
  alternates: { canonical: "/" },
};


const MARQUEE = [
  "Billing",
  "Split payments",
  "Memberships",
  "Combo pricing",
  "Staff commission",
  "Off-peak discounts",
  "Inventory",
  "Attendance",
  "Footfall",
  "Monthly reports",
  "Excel and PDF export",
  "Multiple branches",
  "Invite-only access",
];

const FEATURES = [
  {
    icon: Receipt,
    title: "Billing",
    body: "Bill services, products and combos. Accept cash, UPI, card, or a split across them. Missed bills can be entered with their original date.",
    span: "lg:col-span-2",
  },
  {
    icon: Crown,
    title: "Memberships",
    body: "Membership plans with service allowances, applied automatically when a member is billed.",
    span: "",
  },
  {
    icon: Users,
    title: "Staff and commission",
    body: "Commission is calculated on every bill, with a monthly leaderboard for each branch.",
    span: "",
  },
  {
    icon: Building2,
    title: "Multiple branches",
    body: "Branch owners manage their own branch. Franchise owners see every branch side by side, with a revenue goal for each. A closed branch can be archived and restored later.",
    span: "lg:col-span-2",
  },
  {
    icon: Package,
    title: "Inventory",
    body: "Stock is deducted on every sale and restored if the bill is voided.",
    span: "",
  },
  {
    icon: CalendarCheck,
    title: "Attendance",
    body: "Daily attendance for every staff member, including leave and absence.",
    span: "",
  },
  {
    icon: ChartColumn,
    title: "Reports",
    body: "Revenue, payment methods, services and footfall. Export to Excel or PDF.",
    span: "",
  },
];

const STEPS = [
  {
    icon: Upload,
    title: "Share your price list",
    body: "We import your services and prices. You review every item before it is used for billing.",
  },
  {
    icon: Building2,
    title: "Set up your branches",
    body: "Each branch has its own staff, stock and revenue goal, and all of them appear in the franchise view.",
  },
  {
    icon: Users,
    title: "Invite your staff",
    body: "Add each person by email and assign a role. They sign in with their Google account.",
  },
];

const SECURITY = [
  {
    icon: Lock,
    title: "Invite-only access",
    body: "Only email addresses invited by your salon can sign in.",
  },
  {
    icon: ShieldCheck,
    title: "Separate data",
    body: "Each salon's and each branch's data is kept separate from every other.",
  },
  {
    icon: DatabaseBackup,
    title: "Nightly backups",
    body: "All data is backed up automatically every night.",
  },
  {
    icon: FileSpreadsheet,
    title: "Audit trail",
    body: "Bills are voided, never deleted, and changes are recorded with who made them and when.",
  },
];

export default function WelcomePage() {
  return (
    <div className="relative min-h-dvh overflow-x-clip bg-bg text-cream">
      <SiteNav />

      {/* ---------------------------------------------------------- hero */}
      <section className="relative isolate pt-28 pb-16 sm:pt-36 lg:pb-24">
        <GoldAmbience />
        <div className="vy-grid absolute inset-0 -z-10" aria-hidden="true" />

        <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-[1.15fr_1fr] lg:gap-16">
          <div>
            <p className="vy-rise inline-flex items-center rounded-full border border-gold/30 bg-gold-wash/60 px-3.5 py-1.5 text-xs text-muted">
              Salon and franchise management software
            </p>

            <h1
              className="vy-rise mt-6 font-display text-[2.9rem] leading-[1.02] font-semibold tracking-tight sm:text-6xl lg:text-7xl"
              style={{ animationDelay: "120ms" }}
            >
              Every bill, every branch, every stylist.
              <span className="vy-gold-text mt-2 block">On one screen.</span>
            </h1>

            <p
              className="vy-rise mt-6 max-w-xl text-base leading-relaxed text-dim sm:text-lg"
              style={{ animationDelay: "240ms" }}
            >
              Billing, memberships, staff commission, inventory, attendance and
              reports for salons and salon franchises.
            </p>

            <div
              className="vy-rise relative z-20 mt-9 flex flex-col gap-3 sm:flex-row"
              style={{ animationDelay: "360ms" }}
            >
              <ContactMenu className="vy-shine group inline-flex w-full items-center justify-center gap-2 rounded-lg bg-gold px-6 py-3.5 text-sm font-semibold text-black transition-transform hover:-translate-y-0.5 sm:w-auto">
                Book a demo
                <ArrowRight
                  className="h-4 w-4 transition-transform group-hover:translate-x-1"
                  aria-hidden="true"
                />
              </ContactMenu>
              <a
                href="#commission"
                className="inline-flex items-center justify-center rounded-lg border border-line px-6 py-3.5 text-sm font-medium text-cream transition-colors hover:border-gold/60"
              >
                How commission is calculated
              </a>
            </div>

            <p className="vy-rise mt-7 text-sm text-dim" style={{ animationDelay: "440ms" }}>
              Already use Vylaura?{" "}
              <Link
                href="/login"
                className="font-medium text-gold underline-offset-4 hover:underline"
              >
                Sign in to your account
              </Link>
            </p>
          </div>

          <div
            className="vy-rise flex justify-center px-4 lg:justify-end"
            style={{ animationDelay: "300ms" }}
          >
            <LiveBill />
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------- marquee */}
      <div className="relative border-y border-line-soft bg-black py-5" aria-hidden="true">
        <div className="vy-marquee-mask overflow-hidden">
          <div className="vy-marquee flex w-max gap-10">
            {[...MARQUEE, ...MARQUEE].map((item, i) => (
              <span key={i} className="flex items-center gap-10 text-sm whitespace-nowrap text-dim">
                {item}
                <span className="h-1 w-1 rotate-45 bg-gold/70" />
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------ features */}
      <section id="features" className="scroll-mt-20 py-24 sm:py-32">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <SectionHead
            eyebrow="Features"
            title="Everything your salon needs in one system"
          />

          <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f, i) => (
              <Reveal key={f.title} delay={(i % 3) * 90} className={f.span}>
                <SpotlightCard className="h-full rounded-2xl border border-line bg-card p-7">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-gold/30 bg-gold-wash text-gold">
                    <f.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-5 text-lg font-semibold text-cream">{f.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-dim">{f.body}</p>
                </SpotlightCard>
              </Reveal>
            ))}
          </div>

          <Reveal className="mt-16">
            <StatStrip />
          </Reveal>
        </div>
      </section>

      {/* ---------------------------------------------------- commission */}
      <section
        id="commission"
        className="relative scroll-mt-20 border-y border-line-soft py-24 sm:py-32"
        style={{
          background:
            "radial-gradient(ellipse 80% 60% at 50% 0%, rgba(212,175,55,0.08), transparent 70%)",
        }}
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <SectionHead
            eyebrow="Commission"
            title="How a bill and its commission are calculated"
            body="Turn the options on and off to see how each one changes what the customer pays and what the staff member earns."
          />
          <Reveal className="mt-14">
            <CommissionDemo />
          </Reveal>
        </div>
      </section>

      {/* ----------------------------------------------------- franchise */}
      <section id="franchise" className="scroll-mt-20 py-24 sm:py-32">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:gap-16">
          <Reveal>
            <p className="text-xs tracking-[0.22em] text-muted uppercase">Franchise</p>
            <h2 className="mt-4 font-display text-4xl leading-tight font-semibold sm:text-5xl">
              Every branch
              <br />
              <span className="vy-gold-text">in one view.</span>
            </h2>
            <p className="mt-5 max-w-lg leading-relaxed text-dim">
              Franchise owners can view one branch or all of them together.
              Each branch has its own staff, and the leaderboard ranks them on
              service revenue, with services covered by a membership counted
              at their full price. Revenue reports show the amount actually
              received.
            </p>
          </Reveal>
          <Reveal delay={150}>
            <BranchBoard />
          </Reveal>
        </div>
      </section>

      {/* ----------------------------------------------- getting started */}
      <section
        id="getting-started"
        className="scroll-mt-20 border-t border-line-soft py-24 sm:py-32"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <SectionHead
            eyebrow="Getting started"
            title="Setting up your salon"
            body="Access to Vylaura is by invitation. We set up each salon with the owner."
          />
          <div className="relative mt-16 grid gap-10 md:grid-cols-3 md:gap-6">
            {/* The line joining the three steps on wide screens. */}
            <div
              aria-hidden="true"
              className="absolute top-7 right-[16%] left-[16%] hidden h-px md:block"
              style={{
                background:
                  "linear-gradient(90deg, rgba(212,175,55,0) 0%, rgba(212,175,55,0.55) 20%, rgba(212,175,55,0.55) 80%, rgba(212,175,55,0) 100%)",
              }}
            />
            {STEPS.map((s, i) => (
              <Reveal key={s.title} delay={i * 140}>
                <div className="relative text-center">
                  <span className="relative mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-gold/50 bg-black text-gold shadow-[0_0_30px_-6px_rgba(212,175,55,0.5)]">
                    <s.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <p className="mt-5 text-xs tracking-wider text-muted uppercase">Step {i + 1}</p>
                  <h3 className="mt-1 text-lg font-semibold">{s.title}</h3>
                  <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-dim">{s.body}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------ upcoming */}
      <section className="py-8 sm:py-12">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <Reveal>
            <div className="grid gap-4 md:grid-cols-2">
              <Upcoming
                icon={MessageCircle}
                title="WhatsApp bills"
                body="Bills sent to the customer on WhatsApp after payment, with a link to leave a Google review."
                status="Pending Meta verification"
              />
              <Upcoming
                icon={Star}
                title="Google reviews"
                body="Google reviews for every branch in one place. Replies are drafted for the owner to approve before posting."
                status="Pending Google approval"
              />
            </div>
          </Reveal>
        </div>
      </section>

      {/* ------------------------------------------------------ security */}
      <section className="py-24 sm:py-28">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <SectionHead eyebrow="Security" title="How your data is protected" />
          <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {SECURITY.map((t, i) => (
              <Reveal key={t.title} delay={i * 90}>
                <div className="h-full rounded-2xl border border-line-soft p-6">
                  <t.icon className="h-5 w-5 text-gold" aria-hidden="true" />
                  <h3 className="mt-4 font-semibold">{t.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-dim">{t.body}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------- contact */}
      <section id="contact" className="scroll-mt-20 px-4 pb-24 sm:px-6 sm:pb-32">
        <Reveal>
          <div
            className="relative mx-auto max-w-5xl rounded-3xl border border-gold/30 px-6 py-16 text-center sm:px-12 sm:py-20"
            style={{
              background:
                "radial-gradient(ellipse at 50% 0%, rgba(212,175,55,0.2) 0%, rgba(212,175,55,0.04) 45%, rgba(0,0,0,0) 70%), #070707",
            }}
          >
            <div className="vy-grid absolute inset-0 rounded-3xl opacity-60" aria-hidden="true" />
            <div className="relative">
              <VylauraMark className="mx-auto h-14 w-14" />
              <h2 className="mt-6 font-display text-4xl font-semibold sm:text-5xl">
                Contact us
              </h2>
              <p className="mx-auto mt-4 max-w-lg text-dim">
                To book a demo or ask a question, email us.
              </p>
              <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <ContactMenu
                  align="center"
                  className="vy-shine inline-flex items-center gap-2 rounded-lg bg-gold px-6 py-3.5 text-sm font-semibold text-black transition-transform hover:-translate-y-0.5"
                >
                  <Mail className="h-4 w-4" aria-hidden="true" />
                  {CONTACT_EMAIL}
                </ContactMenu>
                <Link
                  href="/login"
                  className="inline-flex items-center rounded-lg border border-line px-6 py-3.5 text-sm font-medium transition-colors hover:border-gold/60"
                >
                  Already a customer? Sign in
                </Link>
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      {/* -------------------------------------------------------- footer */}
      <footer className="border-t border-line-soft">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
          <div>
            <div className="flex items-center gap-2.5">
              <VylauraMark className="h-8 w-8" />
              <span className="font-display text-2xl font-semibold">Vylaura</span>
            </div>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-dim">
              Vylaura is a product of{" "}
              <span className="text-cream">Rama Bhargav Industries Private Limited</span>.
              <br />
              CIN U15201TS2025PTC207028
            </p>
            <p className="mt-3 flex max-w-sm gap-2 text-sm leading-relaxed text-dim">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
              Flat 203, Mayukha Residency, Nagaram, Hyderabad 500083, Telangana, India
            </p>
          </div>

          <div>
            <p className="text-xs tracking-[0.2em] text-muted uppercase">Contact</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <ContactMenu direction="up" subject="Vylaura" className="text-dim hover:text-cream">
                  {CONTACT_EMAIL}
                </ContactMenu>
              </li>
              <li>
                <ContactMenu
                  direction="up"
                  email="rama@vylaura.com"
                  subject="Vylaura"
                  className="text-dim hover:text-cream"
                >
                  rama@vylaura.com
                </ContactMenu>
              </li>
            </ul>
          </div>

          <div>
            <p className="text-xs tracking-[0.2em] text-muted uppercase">Company</p>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <Link href="/privacy" className="text-dim hover:text-cream">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link href="/terms" className="text-dim hover:text-cream">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link href="/login" className="text-dim hover:text-cream">
                  Sign in
                </Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="border-t border-line-soft">
          <p className="mx-auto max-w-6xl px-4 py-6 text-xs text-dim sm:px-6">
            © {new Date().getFullYear()} Rama Bhargav Industries Private Limited. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}

function SectionHead({
  eyebrow,
  title,
  body,
}: {
  eyebrow: string;
  title: string;
  body?: string;
}) {
  return (
    <Reveal className="mx-auto max-w-2xl text-center">
      <p className="text-xs tracking-[0.22em] text-muted uppercase">{eyebrow}</p>
      <h2 className="mt-4 font-display text-4xl leading-tight font-semibold sm:text-5xl">
        {title}
      </h2>
      {body && <p className="mt-5 leading-relaxed text-dim">{body}</p>}
    </Reveal>
  );
}

function Upcoming({
  icon: Icon,
  title,
  body,
  status,
}: {
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  title: string;
  body: string;
  status: string;
}) {
  return (
    <div className="flex h-full gap-5 rounded-2xl border border-dashed border-gold/30 bg-gold-wash/30 p-6">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-gold/30 text-gold">
        <Icon className="h-5 w-5" aria-hidden={true} />
      </span>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold">{title}</h3>
          <span className="rounded-full border border-warning/40 bg-warning-wash px-2 py-0.5 text-[0.65rem] text-warning">
            {status}
          </span>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-dim">{body}</p>
      </div>
    </div>
  );
}
