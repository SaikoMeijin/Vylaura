"use client";

import { LogOut } from "lucide-react";
import { useMe } from "@/hooks/use-me";
import { supabase } from "@/lib/supabase/client";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import type { Role } from "@/types/auth";

const ROLE_LABEL: Record<Role, string> = {
  super_owner: "Super Owner",
  owner: "Owner",
  receptionist: "Receptionist",
  staff: "Staff",
};

const ROLE_BLURB: Record<Role, string> = {
  super_owner: "You can see and manage every branch in the franchise.",
  owner: "You manage one branch: its team, menu, stock and reports.",
  receptionist:
    "You handle the counter: billing, customers, invoices and memberships.",
  staff: "You can ring up bills and see your own invoices and performance.",
};

export default function ProfilePage() {
  const { data: me, error, isLoading, refetch } = useMe();

  async function signOut() {
    await supabase().auth.signOut();
    window.location.href = "/login";
  }

  if (isLoading) {
    return (
      <div className="space-y-4 px-5 py-6 md:px-8">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-56 w-full max-w-xl" />
      </div>
    );
  }

  if (error || !me) {
    return (
      <div className="px-5 py-6 md:px-8">
        <PageHeader title="Profile" />
        <Card>
          <ErrorState error={error} onRetry={() => refetch()} />
        </Card>
      </div>
    );
  }

  return (
    <div className="px-5 py-6 md:px-8">
      <PageHeader title="Profile" subtitle="Your account and access" />

      <Card className="max-w-xl p-6">
        <h2 className="font-display text-3xl font-semibold text-cream">
          {me.name}
        </h2>
        <p className="mt-1 font-mono text-sm text-dim">{me.email}</p>

        <dl className="mt-6 space-y-4 border-t border-line-soft pt-5 text-sm">
          <Row label="Role" value={ROLE_LABEL[me.role]} />
          <Row
            label="Branch"
            value={
              me.branch
                ? `${me.branch.name} · ${me.branch.code}`
                : "All branches"
            }
          />
          <Row label="Franchise" value={me.franchise.name} />
          <Row
            label="Performs services"
            value={me.staffId ? "Yes, you can be picked on a bill" : "No"}
          />
        </dl>

        <p className="mt-5 rounded-lg border border-line bg-card-hover px-3.5 py-2.5 text-xs leading-relaxed text-dim">
          {ROLE_BLURB[me.role]} Your name, role and branch are set by an owner, so
          ask them if any of it is wrong. There is no password to change:
          sign-in goes through your Google account.
        </p>

        <Button className="mt-6" onClick={signOut}>
          <LogOut className="h-4 w-4" />
          Sign out
        </Button>
      </Card>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <dt className="text-dim">{label}</dt>
      <dd className="font-medium text-cream">{value}</dd>
    </div>
  );
}
