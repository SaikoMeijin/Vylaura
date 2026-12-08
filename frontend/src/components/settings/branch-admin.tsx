"use client";

import { useState } from "react";
import { Archive, Plus, RotateCcw } from "lucide-react";
import type { BranchRecord } from "@/types/branch";
import {
  useAllBranches,
  useArchiveBranch,
  useCreateBranch,
} from "@/hooks/use-branch-admin";
import { useBranchScope } from "@/lib/branch-scope";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorNote } from "@/components/ui/states";

/**
 * Opening and closing branches, for a Super Owner.
 *
 * THERE IS NO DELETE, and that is the point of this screen rather than an
 * omission from it. A branch carries every invoice ever raised at that
 * location, the staff who worked there and the stock that moved through it.
 * Archiving withdraws it from every operational list and can be undone; the
 * destructive operation does not exist in the API at all.
 */
export function BranchAdmin() {
  const { isSuperOwner } = useBranchScope();
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState<BranchRecord | null>(null);

  const all = useAllBranches(isSuperOwner);
  const archive = useArchiveBranch();

  // An Owner has exactly one branch and no business opening another.
  if (!isSuperOwner) return null;

  const branches = all.data ?? [];
  const active = branches.filter((b) => !b.isArchived);
  const archived = branches.filter((b) => b.isArchived);

  return (
    <>
      <Card className="max-w-2xl p-5">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h2 className="text-[0.95rem] font-semibold text-cream">
              Branches
            </h2>
            <p className="mt-0.5 text-xs text-dim">
              Open a branch, then invite its Owner from Team &amp; access. They
              can add their own receptionists and staff from there.
            </p>
          </div>
          <Button variant="primary" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" />
            Add branch
          </Button>
        </div>

        <ErrorNote error={all.error ?? archive.error} />

        {all.isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {active.map((b) => (
              <li
                key={b.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div>
                  <span className="tabular text-sm font-medium text-cream">
                    {b.code}
                  </span>
                  <span className="ml-2 text-sm text-dim">{b.name}</span>
                </div>
                <Button
                  variant="ghost"
                  disabled={archive.isPending || active.length <= 1}
                  title={
                    active.length <= 1
                      ? "A franchise needs at least one active branch."
                      : undefined
                  }
                  onClick={() => setClosing(b)}
                >
                  <Archive className="h-4 w-4" />
                  Archive
                </Button>
              </li>
            ))}
          </ul>
        )}

        {archived.length > 0 && (
          <div className="mt-5 border-t border-line pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-dim">
              Archived
            </h3>
            <p className="mt-1 text-xs text-dim">
              Nothing was deleted. Their bills and history are intact and still
              count in reports for the periods they traded.
            </p>
            <ul className="mt-2 divide-y divide-line">
              {archived.map((b) => (
                <li
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div>
                    <span className="tabular text-sm font-medium text-dim">
                      {b.code}
                    </span>
                    <span className="ml-2 text-sm text-dim">{b.name}</span>
                  </div>
                  <Button
                    variant="ghost"
                    disabled={archive.isPending}
                    onClick={() => archive.mutate({ id: b.id, archive: false })}
                  >
                    <RotateCcw className="h-4 w-4" />
                    Restore
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      {adding && <AddBranchDialog onClose={() => setAdding(false)} />}

      {closing && (
        <Modal title={`Archive ${closing.code}?`} onClose={() => setClosing(null)}>
          <div className="space-y-4">
            <p className="text-sm text-dim">
              <span className="text-cream">{closing.name}</span> will be
              withdrawn from the branch switcher, billing and every list.
            </p>

            {/* The side effect that is not obvious from the word "archive",
                and the one somebody would be upset to discover afterwards. */}
            <div className="rounded-lg border border-gold/35 bg-gold-wash px-3.5 py-2.5">
              <p className="text-sm font-medium text-cream">
                Everyone at this branch loses access
              </p>
              <p className="mt-1 text-xs text-dim">
                Its Owner, receptionists and staff are deactivated at the same
                time, taking effect on their next request. Restoring the branch
                brings back exactly the people it took, and nobody you had
                already revoked.
              </p>
            </div>

            <p className="text-xs text-dim">
              Nothing is deleted. Every bill, customer and stock movement stays
              exactly as it is, and still counts in reports for the periods this
              branch traded. You can restore it at any time.
            </p>

            <ErrorNote error={archive.error} />

            <div className="flex items-center justify-end gap-2">
              <Button variant="ghost" onClick={() => setClosing(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={archive.isPending}
                onClick={() =>
                  archive.mutate(
                    { id: closing.id, archive: true },
                    { onSuccess: () => setClosing(null) },
                  )
                }
              >
                {archive.isPending ? "Archiving…" : "Archive branch"}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

function AddBranchDialog({ onClose }: { onClose: () => void }) {
  const create = useCreateBranch();

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");

  /* The server enforces this too. Checking here turns a round trip into
     immediate feedback while someone is typing the code. */
  const codeOk = /^[A-Z0-9]{2,10}$/.test(code);
  const ready = codeOk && name.trim().length > 0;

  return (
    <Modal title="Add a branch" onClose={onClose}>
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="nb-code">Branch code</Label>
          <Input
            id="nb-code"
            value={code}
            autoFocus
            maxLength={10}
            className="tabular"
            placeholder="MUM01"
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
          <p className="text-xs text-dim">
            {code && !codeOk
              ? "Two to ten characters, capitals and digits only."
              : "This becomes the invoice-number prefix, e.g. MUM01-000123. It cannot be changed afterwards, because every bill this branch ever raises carries it."}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="nb-name">Branch name</Label>
          <Input
            id="nb-name"
            value={name}
            placeholder="Banjara Hills"
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="nb-address">Address</Label>
          <Input
            id="nb-address"
            value={address}
            placeholder="Printed on the invoice PDF"
            onChange={(e) => setAddress(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="nb-phone">Phone</Label>
          <Input
            id="nb-phone"
            className="tabular"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>

        <p className="rounded-lg border border-gold/30 bg-gold-wash px-3.5 py-2.5 text-xs text-dim">
          The branch opens with the standard defaults: a monthly goal of
          &#8377;6,00,000, opening hours of 10:00 to 21:00, and a cap of 300
          marketing messages a month. Adjust them on the Branch tab once it
          exists.
        </p>

        <ErrorNote error={create.error} />

        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!ready || create.isPending}
            onClick={() =>
              create.mutate(
                {
                  code: code.trim(),
                  name: name.trim(),
                  address: address.trim() || null,
                  phone: phone.trim() || null,
                },
                { onSuccess: onClose },
              )
            }
          >
            {create.isPending ? "Opening…" : "Open branch"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
