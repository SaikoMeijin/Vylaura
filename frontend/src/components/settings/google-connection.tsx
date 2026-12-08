"use client";

import { useState } from "react";
import { Link2, Unlink } from "lucide-react";
import {
  useGoogleAuthUrl,
  useGoogleConnection,
  useGoogleDisconnect,
  useGoogleLocations,
} from "@/hooks/use-google-connection";
import { useUpdateBranch } from "@/hooks/use-branch-admin";
import { formatDateTime } from "@/lib/format";
import type { BranchRecord } from "@/types/branch";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorNote } from "@/components/ui/states";

/**
 * Connecting THIS branch's own Google Business Profile.
 *
 * Each salon authorises under its own Google account and can revoke at any
 * time, from here or from their Google account settings. Vylaura never becomes
 * a permanent manager of a listing it was not explicitly given.
 *
 * The flow deliberately leaves the app: Google's consent screen is the only
 * place an owner can see what they are granting, and nothing here tries to
 * summarise or pre-empt it.
 */
export function GoogleConnection({ branch }: { branch: BranchRecord }) {
  const branchId = branch.id;
  const connection = useGoogleConnection(branchId);
  const authUrl = useGoogleAuthUrl();
  const disconnect = useGoogleDisconnect();

  if (connection.isLoading) return <Skeleton className="h-24 w-full" />;
  if (connection.error) return <ErrorNote error={connection.error} />;

  const c = connection.data;
  if (!c) return null;

  // The server is missing credentials. That is on us, not on the salon, so the
  // message says so rather than showing a button that cannot work.
  if (!c.available) {
    return (
      <div className="rounded-lg border border-line bg-bg/40 px-4 py-3">
        <p className="text-sm text-cream">Google reviews are not set up yet</p>
        <p className="mt-1 text-xs text-dim">
          {c.unavailableReason ??
            "The server is not configured for Google Business Profile."}
        </p>
      </div>
    );
  }

  if (c.connected) {
    return (
      <div className="rounded-lg border border-line bg-bg/40 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-cream">
              Connected{c.accountEmail ? ` as ${c.accountEmail}` : ""}
            </p>
            <p className="mt-0.5 text-xs text-dim">
              {c.connectedAt
                ? `Since ${formatDateTime(c.connectedAt)}. `
                : ""}
              Vylaura reads reviews on this location and posts replies to them.
              It never changes your business information, hours, photos or
              posts.
            </p>
          </div>
          <Button
            variant="ghost"
            disabled={disconnect.isPending}
            onClick={() => disconnect.mutate(branchId)}
          >
            <Unlink className="h-4 w-4" />
            {disconnect.isPending ? "Disconnecting…" : "Disconnect"}
          </Button>
        </div>

        {/* Google has stopped accepting the stored token. Polling has stopped
            for this branch, so saying so is the whole point. */}
        {c.error && (
          <div className="mt-3 rounded-lg border border-error/40 bg-error-wash px-3.5 py-2.5">
            <p className="text-sm font-medium text-cream">
              This connection has stopped working
            </p>
            <p className="mt-0.5 text-xs text-dim">
              {c.error} Reviews are not being read until you reconnect.
            </p>
          </div>
        )}

        <LocationChoice branch={branch} locationId={c.locationId} />
        <AutoReplySwitch branch={branch} />

        <ErrorNote error={disconnect.error} />
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-line bg-bg/40 px-4 py-3">
      <p className="text-sm font-medium text-cream">
        Connect your Google Business Profile
      </p>
      <p className="mt-1 text-xs text-dim">
        You will be taken to Google to approve it, under your own account.
        Vylaura reads reviews on the location you choose and drafts a reply to
        each. Replies to 3 stars or fewer are never posted without you; replies
        to 4 and 5 stars are posted automatically unless you switch that off.
        You can disconnect here or at myaccount.google.com/permissions at any
        time.
      </p>

      <div className="mt-3">
        <Button
          variant="primary"
          disabled={authUrl.isPending}
          onClick={() =>
            authUrl.mutate(branchId, {
              // A full navigation, not a popup: the owner needs to see Google's
              // own address bar and consent screen.
              onSuccess: (result) => {
                window.location.href = result.url;
              },
            })
          }
        >
          <Link2 className="h-4 w-4" />
          {authUrl.isPending ? "Opening Google…" : "Connect Google"}
        </Button>
      </div>

      <ErrorNote error={authUrl.error} />
    </div>
  );
}

/**
 * Which Google location this branch reads, chosen from the ones its Google
 * account actually manages.
 *
 * The reviews API addresses a location as `accounts/{a}/locations/{l}`, and
 * Google shows an owner neither number anywhere. This used to say "add your
 * Google location id below" with no field below to add it in, so the feature
 * could not be finished by anyone but an engineer.
 */
function LocationChoice({
  branch,
  locationId,
}: {
  branch: BranchRecord;
  locationId: string | null;
}) {
  const [changing, setChanging] = useState(false);
  const choosing = !locationId || changing;
  const locations = useGoogleLocations(branch.id, choosing);
  const update = useUpdateBranch();

  if (!choosing) {
    const current = locations.data?.find((l) => l.id === locationId);
    return (
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <p className="text-xs text-dim">
          Reading reviews for{" "}
          <span className="text-cream">{current?.title ?? "your chosen location"}</span>
        </p>
        <Button size="sm" variant="ghost" onClick={() => setChanging(true)}>
          Change location
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-2 border-t border-line pt-3">
      <p className="text-sm text-cream">
        {locationId ? "Choose a different location" : "Choose the location for this branch"}
      </p>
      {locations.isLoading ? (
        <Skeleton className="h-10 w-full" />
      ) : locations.error ? (
        <ErrorNote error={locations.error} />
      ) : (locations.data ?? []).length === 0 ? (
        <p className="text-xs text-dim">
          This Google account does not manage any business locations. Connect
          the account that manages this salon&apos;s Business Profile.
        </p>
      ) : (
        <Select
          aria-label="Google location"
          value={locationId ?? ""}
          disabled={update.isPending}
          onChange={(e) => {
            if (!e.target.value) return;
            update.mutate(
              { id: branch.id, patch: { googleLocationId: e.target.value } },
              { onSuccess: () => setChanging(false) },
            );
          }}
        >
          <option value="">Select a location…</option>
          {(locations.data ?? []).map((l) => (
            <option key={l.id} value={l.id}>
              {l.address ? `${l.title} — ${l.address}` : l.title}
            </option>
          ))}
        </Select>
      )}
      {changing && (
        <Button size="sm" variant="ghost" onClick={() => setChanging(false)}>
          Cancel
        </Button>
      )}
      <ErrorNote error={update.error} />
    </div>
  );
}

/**
 * Whether replies to 4-5 star reviews go out without the owner.
 *
 * ON unless switched off, which is how every branch behaved before the switch
 * existed. 1-3 star replies always wait for the owner, whatever this says -
 * so the label promises nothing about them beyond that.
 */
function AutoReplySwitch({ branch }: { branch: BranchRecord }) {
  const update = useUpdateBranch();
  const on = branch.settings?.reviewAutoReply !== false;

  return (
    <div className="mt-3 border-t border-line pt-3">
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-[#d4af37]"
          checked={on}
          disabled={update.isPending}
          onChange={(e) =>
            update.mutate({
              id: branch.id,
              patch: { settings: { reviewAutoReply: e.target.checked } },
            })
          }
        />
        <span>
          <span className="block text-sm text-cream">
            Post replies to 4 and 5 star reviews automatically
          </span>
          <span className="block text-xs text-dim">
            {on
              ? "Replies to 4 and 5 star reviews are posted as soon as they are drafted. Replies to 3 stars or fewer always wait for you."
              : "Every reply waits for you to approve it before it is posted."}
          </span>
        </span>
      </label>
      <ErrorNote error={update.error} />
    </div>
  );
}
