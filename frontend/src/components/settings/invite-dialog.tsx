"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/field";
import { ErrorNote } from "@/components/ui/states";
import { FieldError } from "@/components/services/service-dialog";
import { useBranchScope } from "@/lib/branch-scope";
import { useMe } from "@/hooks/use-me";
import type { InviteInput } from "@/types/user";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RATE = /^\d{1,3}(\.\d{1,2})?$/;

export function InviteDialog({
  onClose,
  onInvite,
  isPending,
  error,
}: {
  onClose: () => void;
  onInvite: (input: InviteInput) => void;
  isPending: boolean;
  error: unknown;
}) {
  const { data: me } = useMe();
  const { branches, branchId, isSuperOwner } = useBranchScope();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<InviteInput["role"]>("receptionist");
  const [branch, setBranch] = useState(branchId ?? "");
  const [performsServices, setPerformsServices] = useState(false);
  const [rate, setRate] = useState("5");
  const [touched, setTouched] = useState(false);

  const badEmail = !EMAIL.test(email.trim());
  const noName = name.trim().length === 0;
  const badRate = performsServices && !RATE.test(rate);
  /* Only a Super Owner picks a branch. An Owner can only invite into theirs,
     and the server enforces that regardless of what is sent. */
  const needsBranch = isSuperOwner && !branch;

  return (
    <Modal title="Invite someone" onClose={onClose}>
      <div className="space-y-4">
        <p className="rounded-lg border border-line bg-card-hover px-3.5 py-2.5 text-xs leading-relaxed text-dim">
          No email is sent and there is no password. Adding someone here is what
          lets their Google account in. Until then, signing in gives them
          &quot;Access denied&quot;. The address below must be the exact Google
          account they will use.
        </p>

        <div className="space-y-1.5">
          <Label htmlFor="inv-name">Name</Label>
          <Input
            id="inv-name"
            autoFocus
            placeholder="e.g. Priya Sharma"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {touched && noName && <FieldError message="Enter a name." />}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="inv-email">Google email</Label>
          <Input
            id="inv-email"
            type="email"
            autoComplete="off"
            placeholder="name@gmail.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setTouched(true);
            }}
          />
          {touched && badEmail && (
            <FieldError message="Enter a valid email address." />
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="inv-role">Role</Label>
            <Select
              id="inv-role"
              value={role}
              onChange={(e) =>
                setRole(e.target.value as InviteInput["role"])
              }
            >
              {/* Only a Super Owner may create an Owner - the server's
                  assertMayCreateRole refuses otherwise. */}
              {me?.role === "super_owner" && <option value="owner">Owner</option>}
              <option value="receptionist">Receptionist</option>
              <option value="staff">Staff</option>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="inv-phone">Phone (optional)</Label>
            <Input
              id="inv-phone"
              type="tel"
              inputMode="tel"
              className="tabular"
              placeholder="10-digit mobile"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
        </div>

        {isSuperOwner && (
          <div className="space-y-1.5">
            <Label htmlFor="inv-branch">Branch</Label>
            <Select
              id="inv-branch"
              value={branch}
              onChange={(e) => {
                setBranch(e.target.value);
                setTouched(true);
              }}
            >
              <option value="">Choose a branch…</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} - {b.name}
                </option>
              ))}
            </Select>
            {touched && needsBranch && (
              <FieldError message="Choose which branch they work at." />
            )}
          </div>
        )}

        <label className="flex items-start gap-3 rounded-lg border border-line p-3">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-[#d4af37]"
            checked={performsServices}
            onChange={(e) => setPerformsServices(e.target.checked)}
          />
          <span>
            <span className="block text-sm text-cream">
              They also perform services
            </span>
            <span className="block text-xs text-dim">
              Creates a staff record too, so they can be picked on a bill and
              earn commission. Tick this for a receptionist who also cuts hair.
            </span>
          </span>
        </label>

        {performsServices && (
          <div className="space-y-1.5">
            <Label htmlFor="inv-rate">Commission rate</Label>
            <div className="flex items-center gap-2">
              <Input
                id="inv-rate"
                inputMode="decimal"
                className="tabular"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
              />
              <span className="text-sm text-dim">%</span>
            </div>
            {touched && badRate && (
              <FieldError message="Enter a rate like 5 or 5.00" />
            )}
          </div>
        )}

        <ErrorNote error={error} />

        <div className="flex gap-2 pt-1">
          <Button type="button" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            className="flex-1"
            disabled={isPending || noName || badEmail || badRate || needsBranch}
            onClick={() => {
              setTouched(true);
              onInvite({
                name: name.trim(),
                email: email.trim(),
                phone: phone.trim() || null,
                role,
                branchId: branch || undefined,
                alsoPerformsServices: performsServices,
                commissionRate: performsServices ? rate : undefined,
              });
            }}
          >
            {isPending ? "Inviting…" : "Send invite"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
