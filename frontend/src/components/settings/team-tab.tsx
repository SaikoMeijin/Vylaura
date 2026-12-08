"use client";

import { useState } from "react";
import { Pencil, UserPlus, UserX } from "lucide-react";
import { useInviteUser, useRevokeUser, useTeam } from "@/hooks/use-users";
import { useMe } from "@/hooks/use-me";
import { formatPhone } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SkeletonRows } from "@/components/ui/skeleton";
import { EmptyState, ErrorNote, ErrorState } from "@/components/ui/states";
import {
  RecordCard,
  RecordCardActions,
  RecordCardHeader,
  RecordCardList,
  RecordFields,
} from "@/components/ui/record-card";
import { InviteDialog } from "./invite-dialog";
import { EditUserDialog } from "./edit-user-dialog";
import type { Role } from "@/types/auth";
import type { TeamMember } from "@/types/user";

const ROLE_LABEL: Record<Role, string> = {
  super_owner: "Super Owner",
  owner: "Owner",
  receptionist: "Receptionist",
  staff: "Staff",
};

export function TeamTab() {
  const me = useMe();
  const team = useTeam();
  const invite = useInviteUser();
  const revoke = useRevokeUser();
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<TeamMember | null>(null);

  const rows = team.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-xl text-sm leading-relaxed text-dim">
          Access is invite-only. Adding someone here creates the record that
          lets their Google account in. There is no sign-up page and no
          password. Until they appear in this list, signing in gives them
          &quot;Access denied&quot;.
        </p>
        <Button variant="primary" onClick={() => setInviting(true)}>
          <UserPlus className="h-4 w-4" />
          Invite someone
        </Button>
      </div>

      <Card className="overflow-hidden">
        {team.isLoading ? (
          <SkeletonRows rows={5} />
        ) : team.error ? (
          <ErrorState error={team.error} onRetry={() => team.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No one invited yet"
            hint="Invite the people who need to sign in - receptionists, owners and staff."
            action={
              <Button
                size="sm"
                variant="primary"
                onClick={() => setInviting(true)}
              >
                Invite the first person
              </Button>
            }
          />
        ) : (
          <>
          {/* PHONE: one card per person on the team. */}
          <div className="p-3 md:hidden">
            <RecordCardList>
              {rows.map((u) => (
                <RecordCard
                  key={u.id}
                  className={u.isActive ? undefined : "opacity-55"}
                >
                  <RecordCardHeader
                    title={u.name}
                    subtitle={
                      <span className="font-mono">{u.email}</span>
                    }
                    trailing={
                      !u.isActive ? (
                        <Badge className="border-line bg-card-hover text-dim">
                          Revoked
                        </Badge>
                      ) : u.hasSignedIn ? (
                        <Badge className="border-success/35 bg-success-wash text-success">
                          Active
                        </Badge>
                      ) : (
                        /* Invited but never signed in - useful for chasing
                           someone who says they cannot get in. */
                        <Badge className="border-warning/40 bg-warning-wash text-warning">
                          Not signed in
                        </Badge>
                      )
                    }
                  />

                  <RecordFields
                    columns={2}
                    items={[
                      { label: "Role", value: ROLE_LABEL[u.role] },
                      {
                        label: "Branch",
                        value: u.branch?.code ?? "All branches",
                      },
                      { label: "Phone", value: u.phone ? formatPhone(u.phone) : "-" },
                    ]}
                  />

                  {/*
                   * You cannot revoke yourself, and the server refuses it
                   * outright. Showing the button anyway produced a click that
                   * silently did nothing, which reads as a broken app rather
                   * than as a rule.
                   */}
                  {u.id === me.data?.id ? (
                    <p className="mt-3 border-t border-line-soft pt-3 text-xs text-dim">
                      This is your account
                    </p>
                  ) : (
                    u.isActive && (
                      <RecordCardActions>
                        <Button size="sm" onClick={() => setEditing(u)}>
                          <Pencil className="h-4 w-4" />
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={revoke.isPending}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Revoke access for ${u.name}? Their past invoices are kept.`,
                              )
                            ) {
                              revoke.mutate(u.id);
                            }
                          }}
                        >
                          <UserX className="h-4 w-4" />
                          Revoke
                        </Button>
                      </RecordCardActions>
                    )
                  )}
                </RecordCard>
              ))}
            </RecordCardList>
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[44rem] text-sm">
              <thead>
                <tr className="border-b border-line text-left">
                  <Th>Name</Th>
                  <Th>Google email</Th>
                  <Th>Role</Th>
                  <Th>Branch</Th>
                  <Th>Status</Th>
                  <th className="w-24" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {rows.map((u) => (
                  <tr
                    key={u.id}
                    className={
                      u.isActive ? "hover:bg-card-hover" : "opacity-55"
                    }
                  >
                    <td className="py-3 pr-3 pl-4">
                      <span className="block font-medium text-cream">
                        {u.name}
                      </span>
                      {u.phone && (
                        <span className="tabular block text-xs text-dim">
                          {formatPhone(u.phone)}
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-3 font-mono text-xs text-dim">
                      {u.email}
                    </td>
                    <td className="py-3 pr-3 text-dim">{ROLE_LABEL[u.role]}</td>
                    <td className="py-3 pr-3 text-dim">
                      {u.branch?.code ?? "All branches"}
                    </td>
                    <td className="py-3 pr-3">
                      {!u.isActive ? (
                        <Badge className="border-line bg-card-hover text-dim">
                          Revoked
                        </Badge>
                      ) : u.hasSignedIn ? (
                        <Badge className="border-success/35 bg-success-wash text-success">
                          Active
                        </Badge>
                      ) : (
                        /* Invited but never signed in - useful for chasing
                           someone who says they cannot get in. */
                        <Badge className="border-warning/40 bg-warning-wash text-warning">
                          Not signed in yet
                        </Badge>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-right">
                      {/*
                       * You cannot revoke yourself, and the server refuses it
                       * outright. Showing the button anyway produced a click
                       * that silently did nothing, which reads as a broken
                       * app rather than as a rule.
                       */}
                      {u.id === me.data?.id ? (
                        <span className="text-xs text-dim">You</span>
                      ) : (
                        u.isActive && (
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              aria-label={`Edit ${u.name}`}
                              onClick={() => setEditing(u)}
                              className="rounded p-2 text-dim hover:bg-card-hover hover:text-cream"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Revoke access for ${u.name}`}
                              disabled={revoke.isPending}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Revoke access for ${u.name}? Their past invoices are kept.`,
                                  )
                                ) {
                                  revoke.mutate(u.id);
                                }
                              }}
                              className="rounded p-2 text-dim hover:bg-error-wash hover:text-error"
                            >
                              <UserX className="h-4 w-4" />
                            </button>
                          </div>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Card>

      <ErrorNote error={revoke.error} />

      {editing && (
        <EditUserDialog member={editing} onClose={() => setEditing(null)} />
      )}

      {inviting && (
        <InviteDialog
          isPending={invite.isPending}
          error={invite.error}
          onClose={() => {
            setInviting(false);
            invite.reset();
          }}
          onInvite={(input) =>
            invite.mutate(input, { onSuccess: () => setInviting(false) })
          }
        />
      )}
    </div>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return (
    <th className="py-2.5 pr-3 text-left text-xs font-medium tracking-wider text-gold/75 uppercase first:pl-4">
      {children}
    </th>
  );
}
