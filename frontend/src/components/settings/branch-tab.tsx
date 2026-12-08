"use client";

import { useEffect, useState } from "react";
import { formatMoneyWhole } from "@/lib/format";
import { useBranchScope } from "@/lib/branch-scope";
import { useUpdateBranch } from "@/hooks/use-branch-admin";
import { useUploadLogo } from "@/hooks/use-google-connection";
import { GoogleConnection } from "@/components/settings/google-connection";
import { useMe } from "@/hooks/use-me";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/field";
import { EmptyState, ErrorNote } from "@/components/ui/states";

export function BranchTab() {
  const { data: me } = useMe();
  const { branches, current, isSuperOwner } = useBranchScope();
  const update = useUpdateBranch();
  const upload = useUploadLogo();

  /* An Owner sees exactly one branch from GET /branches - their own. A Super
     Owner edits whichever one the switcher has selected. */
  const branch = isSuperOwner ? current : (branches[0] ?? null);

  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [reviewUrl, setReviewUrl] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [goal, setGoal] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!branch) return;
    setName(branch.name);
    setAddress(branch.address ?? "");
    setPhone(branch.phone ?? "");
    setReviewUrl(branch.googleReviewUrl ?? "");
    setGoal(String(branch.settings?.monthlyRevenueGoal ?? 600000));
    setLogoUrl(branch.settings?.logoUrl ?? "");
    setSaved(false);
  }, [branch]);

  if (!branch) {
    return (
      <Card>
        <EmptyState
          title="No branch to configure"
          hint={
            me?.role === "super_owner"
              ? "Pick a working branch in the sidebar first."
              : "Your account is not assigned to a branch. Ask a Super Owner to fix that."
          }
        />
      </Card>
    );
  }

  const goalNumber = Number(goal);
  const badGoal = !Number.isInteger(goalNumber) || goalNumber < 0;

  return (
    <Card className="max-w-2xl p-5">
      <div className="mb-5 flex items-baseline gap-2">
        <h2 className="text-[0.95rem] font-semibold text-cream">
          {branch.code}
        </h2>
        <span className="text-sm text-dim">{branch.name}</span>
      </div>

      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="br-name">Branch name</Label>
          <Input
            id="br-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {/* The code is the invoice-number prefix and is deliberately fixed -
              reusing or changing it would break invoice-number uniqueness for
              the whole franchise history. */}
          <p className="text-xs text-dim">
            The code {branch.code} is fixed. It is the invoice-number prefix,
            e.g. {branch.code}-000123.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="br-goal">Monthly revenue goal</Label>
          <Input
            id="br-goal"
            inputMode="numeric"
            className="tabular"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
          />
          <p className="text-xs text-dim">
            {badGoal
              ? "Enter a whole number of rupees."
              : `Currently ${formatMoneyWhole(goal)}. This drives the goal bar on the dashboard.`}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="br-address">Address</Label>
          <Input
            id="br-address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Printed on the invoice PDF"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="br-phone">Phone</Label>
          <Input
            id="br-phone"
            className="tabular"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="br-logo-file">Logo</Label>

          {/*
            * Upload OR paste a URL, whichever suits.
            *
            * Most owners have the file on their phone and no idea what "a
            * publicly reachable image URL" means, which is how a salon ends up
            * with no logo on its bills at all. Anyone who already hosts theirs,
            * or runs one logo across ten branches, keeps the URL field.
            */}
          <div className="flex flex-wrap items-center gap-3">
            <input
              id="br-logo-file"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={upload.isPending}
              className="block w-full text-xs text-dim file:mr-3 file:rounded-lg file:border-0 file:bg-gold-wash file:px-3 file:py-2 file:text-sm file:font-medium file:text-gold hover:file:bg-gold/20 disabled:opacity-50 sm:w-auto"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;

                const reader = new FileReader();
                reader.onload = () => {
                  upload.mutate(
                    { branchId: branch.id, image: String(reader.result) },
                    {
                      // Reflect the stored URL straight back, so the preview and
                      // a later Save both use the real one.
                      onSuccess: (row) => {
                        const next =
                          (row as { settings?: { logoUrl?: string | null } })
                            .settings?.logoUrl ?? "";
                        setLogoUrl(next);
                      },
                    },
                  );
                };
                reader.readAsDataURL(file);
                // Allow re-picking the same file after a failure.
                e.target.value = "";
              }}
            />
            {upload.isPending && (
              <span className="text-xs text-dim">Uploading…</span>
            )}
          </div>

          <p className="text-xs text-dim">
            PNG, JPG or WebP, under 2 MB. Drawn on the invoice PDF and used in
            the sidebar.
          </p>

          <ErrorNote error={upload.error} />

          <Label htmlFor="br-logo" className="pt-2">
            Or paste a link
          </Label>
          <Input
            id="br-logo"
            type="url"
            value={logoUrl}
            onChange={(e) => setLogoUrl(e.target.value)}
            placeholder="https://…/logo.png"
          />
          <p className="text-xs text-dim">
            It must be publicly reachable, because the PDF is generated on the
            server so it has to fetch the file itself.
          </p>

          {logoUrl.trim() && (
            <div className="flex items-center gap-2 pt-1">
              <span className="text-xs text-dim">Preview:</span>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={logoUrl}
                alt=""
                className="h-8 w-8 rounded object-contain"
              />
            </div>
          )}
        </div>

        <div className="space-y-2 border-t border-line pt-4">
          <Label>Google Business Profile</Label>
          <GoogleConnection branch={branch} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="br-review">Google review link</Label>
          <Input
            id="br-review"
            type="url"
            value={reviewUrl}
            onChange={(e) => setReviewUrl(e.target.value)}
            placeholder="https://g.page/r/…"
          />
          <p className="text-xs text-dim">
            Sent to the customer with their bill over WhatsApp.
          </p>
        </div>

        <ErrorNote error={update.error} />

        <div className="flex items-center gap-3">
          <Button
            variant="primary"
            disabled={update.isPending || badGoal || !name.trim()}
            onClick={() => {
              setSaved(false);
              update.mutate(
                {
                  id: branch.id,
                  patch: {
                    name: name.trim(),
                    address: address.trim() || null,
                    phone: phone.trim() || null,
                    googleReviewUrl: reviewUrl.trim() || null,
                    // Settings merge server-side, so sending only the goal
                    // leaves operating hours and the WhatsApp cap alone.
                    settings: {
                      monthlyRevenueGoal: goalNumber,
                      logoUrl: logoUrl.trim() || null,
                    },
                  },
                },
                { onSuccess: () => setSaved(true) },
              );
            }}
          >
            {update.isPending ? "Saving…" : "Save changes"}
          </Button>

          {saved && <span className="text-sm text-success">Saved</span>}
        </div>
      </div>
    </Card>
  );
}
