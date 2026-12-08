"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/field";
import { ErrorNote } from "@/components/ui/states";
import { FieldError } from "@/components/services/service-dialog";
import { useUpdateUser } from "@/hooks/use-users";
import { useMe } from "@/hooks/use-me";
import { capPhoneInput } from "@/lib/format";
import type { TeamMember } from "@/types/user";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ROLE_LABEL: Record<TeamMember["role"], string> = {
  super_owner: "Super Owner",
  owner: "Owner",
  receptionist: "Receptionist",
  staff: "Staff",
};

/**
 * Correcting a person's details, including the address they sign in with.
 *
 * THE EMAIL IS THE CREDENTIAL. There is no password, so changing it moves
 * access from one Google account to another. The warning below is shown only
 * when the address has actually been edited, because a permanent warning on a
 * dialog people open to fix a typo in a name is one nobody reads.
 */
export function EditUserDialog({
  member,
  onClose,
}: {
  member: TeamMember;
  onClose: () => void;
}) {
  const update = useUpdateUser();
  const { data: me } = useMe();

  const [name, setName] = useState(member.name);
  const [role, setRole] = useState(member.role);
  const [email, setEmail] = useState(member.email);
  const [phone, setPhone] = useState(member.phone ?? "");

  /*
   * WHICH ROLES THIS CALLER MAY HAND OUT.
   *
   * Mirrors MAY_CREATE on the server: a Super Owner may set Owner, and an
   * Owner may not. Neither may set Super Owner - a franchise's Super Owner is
   * created during onboarding and there is no API path to another. This only
   * shapes the dropdown; the server refuses regardless, which is what actually
   * enforces it.
   */
  const assignableRoles: TeamMember["role"][] =
    me?.role === "super_owner"
      ? ["owner", "receptionist", "staff"]
      : ["receptionist", "staff"];

  /*
   * An Owner cannot manage another Owner at all - the server returns 403 - so
   * the control is locked rather than offered and then rejected.
   */
  const mayChangeRole =
    member.role !== "super_owner" &&
    (me?.role === "super_owner" || member.role !== "owner");

  const roleChanged = role !== member.role;

  const nextEmail = email.trim().toLowerCase();
  const emailChanged = nextEmail !== member.email;
  const badEmail = !EMAIL.test(nextEmail);
  const noName = name.trim().length === 0;

  function save() {
    if (noName || badEmail) return;
    update.mutate(
      {
        id: member.id,
        patch: {
          name: name.trim(),
          email: nextEmail,
          phone: phone.trim() || null,
          // Sent only when it actually changed, so an unchanged role never
          // has to pass the server's may-assign check at all.
          ...(roleChanged && mayChangeRole
            ? { role: role as "owner" | "receptionist" | "staff" }
            : {}),
        },
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Modal title={`Edit ${member.name}`} onClose={onClose}>
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="eu-name">Name</Label>
          <Input
            id="eu-name"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <FieldError message={noName ? "Enter a name." : undefined} />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="eu-email">Google email</Label>
          <Input
            id="eu-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <FieldError
            message={badEmail ? "Enter a valid email address." : undefined}
          />
        </div>

        {emailChanged && !badEmail && (
          <p className="rounded-lg border border-warning/40 bg-warning-wash px-3.5 py-2.5 text-xs leading-relaxed text-dim">
            This changes who can sign in.{" "}
            <span className="text-cream">{member.email}</span> loses access
            immediately and <span className="text-cream">{nextEmail}</span>{" "}
            gains it the next time that Google account signs in.
            {member.hasSignedIn
              ? " The previous account is unlinked, so the new one can take over cleanly."
              : ""}{" "}
            Past invoices and performance stay with this person.
          </p>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="eu-phone">Phone</Label>
          <Input
            id="eu-phone"
            inputMode="numeric"
            value={phone}
            onChange={(e) => setPhone(capPhoneInput(e.target.value))}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="eu-role">Role</Label>
          <Select
            id="eu-role"
            value={role}
            disabled={!mayChangeRole}
            onChange={(e) => setRole(e.target.value as TeamMember["role"])}
          >
            {/* The current role is always present, even when it is one this
                caller could not assign - a locked Owner row must still read
                "Owner" rather than falling back to the first option. */}
            {!assignableRoles.includes(member.role) && (
              <option value={member.role}>{ROLE_LABEL[member.role]}</option>
            )}
            {assignableRoles.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </Select>
          {!mayChangeRole && (
            <p className="text-xs text-dim">
              {member.role === "super_owner"
                ? "Super Owner accounts cannot be changed here."
                : "Only a Super Owner can change another Owner's role."}
            </p>
          )}
        </div>

        {roleChanged && mayChangeRole && (
          <p className="rounded-lg border border-warning/40 bg-warning-wash px-3.5 py-2.5 text-xs leading-relaxed text-dim">
            This changes what{" "}
            <span className="text-cream">{member.name}</span> can do and see,
            the next time they load the app. Their past invoices and
            performance stay with them.
          </p>
        )}

        <p className="text-xs text-dim">
          Branch is not editable here. Moving somebody between branches is a
          different decision: revoke this person and invite them again.
        </p>

        <ErrorNote error={update.error} />

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={noName || badEmail || update.isPending}
            onClick={save}
          >
            {update.isPending ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
