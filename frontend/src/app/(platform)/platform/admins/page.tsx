"use client";

import { useState } from "react";
import { Ban, RotateCcw, UserPlus } from "lucide-react";
import {
  useAddPlatformAdmin,
  usePlatformAdmins,
  usePlatformMe,
  useSetPlatformAdminActive,
} from "@/hooks/use-platform";
import { formatDate, formatDateTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import { SkeletonRows } from "@/components/ui/skeleton";
import { ErrorNote, ErrorState } from "@/components/ui/states";
import {
  RecordCard,
  RecordCardActions,
  RecordCardHeader,
  RecordCardList,
  RecordFields,
} from "@/components/ui/record-card";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Vylaura's own staff.
 *
 * These accounts open salons, appoint Super Owners and lift suspensions, so who
 * holds one is not something only the database should know. The routes existed
 * from the start; this screen is what makes them usable.
 *
 * There is no password and no sign-up here either. Adding a row is the entire
 * grant: that Google account can then sign in, and until it appears here it
 * gets the same flat refusal a stranger gets.
 */
export default function PlatformAdminsPage() {
  const me = usePlatformMe();
  const admins = usePlatformAdmins();
  const setActive = useSetPlatformAdminActive();
  const [adding, setAdding] = useState(false);

  const rows = admins.data ?? [];
  const activeCount = rows.filter((a) => a.isActive).length;

  return (
    <div className="px-5 py-6 md:px-8">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl text-gold">Administrators</h1>
          <p className="mt-0.5 text-sm text-dim">
            Who at Vylaura can open a salon, appoint an owner, or lift a
            suspension.
          </p>
        </div>
        <Button variant="primary" onClick={() => setAdding(true)}>
          <UserPlus className="h-4 w-4" />
          Add an administrator
        </Button>
      </div>

      <p className="mb-4 max-w-2xl rounded-lg border border-line bg-card-hover px-3.5 py-2.5 text-xs leading-relaxed text-dim">
        No invitation is sent and no password exists. Adding a row here is what
        lets that Google account in. These accounts have{" "}
        <span className="text-cream">no access to any salon&apos;s data</span>:
        they provision and they count, and holding a salon login as well takes a
        separate grant inside that salon.
      </p>

      <Card className="overflow-hidden">
        {admins.isLoading ? (
          <SkeletonRows rows={3} />
        ) : admins.error ? (
          <ErrorState error={admins.error} onRetry={() => admins.refetch()} />
        ) : (
          <>
          {/* PHONE: one card per administrator. */}
          <div className="p-3 md:hidden">
            <RecordCardList>
              {rows.map((a) => {
                const isMe = a.id === me.data?.id;
                /* The server refuses both of these; showing a control that
                   can only fail reads as a broken app, not as a rule. */
                const lastOne = a.isActive && activeCount <= 1;

                return (
                  <RecordCard
                    key={a.id}
                    className={a.isActive ? undefined : "opacity-55"}
                  >
                    <RecordCardHeader
                      title={a.name}
                      subtitle={
                        <span className="font-mono">{a.email}</span>
                      }
                      trailing={
                        !a.isActive ? (
                          <Badge className="border-line bg-card-hover text-dim">
                            Removed
                          </Badge>
                        ) : a.hasSignedIn ? (
                          <Badge className="border-success/35 bg-success-wash text-success">
                            Active
                          </Badge>
                        ) : (
                          <Badge className="border-warning/40 bg-warning-wash text-warning">
                            Not signed in
                          </Badge>
                        )
                      }
                    />

                    <RecordFields
                      columns={2}
                      items={[
                        { label: "Added", value: formatDate(a.createdAt) },
                        {
                          label: "Last seen",
                          value: a.lastSeenAt
                            ? formatDateTime(a.lastSeenAt)
                            : "Never",
                        },
                      ]}
                    />

                    <RecordCardActions>
                      {isMe ? (
                        <span className="text-xs text-dim">
                          This is your account
                        </span>
                      ) : a.isActive ? (
                        <Button
                          size="sm"
                          variant="danger"
                          title={
                            lastOne
                              ? "The only active administrator cannot be removed"
                              : undefined
                          }
                          disabled={lastOne || setActive.isPending}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Remove ${a.name}? They lose access to the platform area immediately.`,
                              )
                            ) {
                              setActive.mutate({ id: a.id, active: false });
                            }
                          }}
                        >
                          <Ban className="h-4 w-4" />
                          Remove
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          disabled={setActive.isPending}
                          onClick={() =>
                            setActive.mutate({ id: a.id, active: true })
                          }
                        >
                          <RotateCcw className="h-4 w-4" />
                          Restore
                        </Button>
                      )}
                    </RecordCardActions>
                  </RecordCard>
                );
              })}
            </RecordCardList>
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[42rem] text-sm">
              <thead>
                <tr className="border-b border-line text-left">
                  <Th>Name</Th>
                  <Th>Google email</Th>
                  <Th>Added</Th>
                  <Th>Last seen</Th>
                  <Th>Status</Th>
                  <th className="w-16" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {rows.map((a) => {
                  const isMe = a.id === me.data?.id;
                  /* The server refuses both of these; showing a control that
                     can only fail reads as a broken app, not as a rule. */
                  const lastOne = a.isActive && activeCount <= 1;

                  return (
                    <tr
                      key={a.id}
                      className={
                        a.isActive ? "hover:bg-card-hover" : "opacity-55"
                      }
                    >
                      <td className="py-3 pr-3 pl-4 font-medium text-cream">
                        {a.name}
                      </td>
                      <td className="py-3 pr-3 font-mono text-xs text-dim">
                        {a.email}
                      </td>
                      <td className="py-3 pr-3 text-xs text-dim">
                        {formatDate(a.createdAt)}
                      </td>
                      <td className="py-3 pr-3 text-xs text-dim">
                        {a.lastSeenAt ? formatDateTime(a.lastSeenAt) : "Never"}
                      </td>
                      <td className="py-3 pr-3">
                        {!a.isActive ? (
                          <Badge className="border-line bg-card-hover text-dim">
                            Removed
                          </Badge>
                        ) : a.hasSignedIn ? (
                          <Badge className="border-success/35 bg-success-wash text-success">
                            Active
                          </Badge>
                        ) : (
                          <Badge className="border-warning/40 bg-warning-wash text-warning">
                            Not signed in yet
                          </Badge>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-right">
                        {isMe ? (
                          <span className="text-xs text-dim">You</span>
                        ) : a.isActive ? (
                          <button
                            type="button"
                            aria-label={`Remove ${a.name}`}
                            title={
                              lastOne
                                ? "The only active administrator cannot be removed"
                                : `Remove ${a.name}`
                            }
                            disabled={lastOne || setActive.isPending}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Remove ${a.name}? They lose access to the platform area immediately.`,
                                )
                              ) {
                                setActive.mutate({ id: a.id, active: false });
                              }
                            }}
                            className="rounded p-2 text-dim hover:bg-error-wash hover:text-error disabled:opacity-30"
                          >
                            <Ban className="h-4 w-4" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Restore ${a.name}`}
                            title={`Restore ${a.name}`}
                            disabled={setActive.isPending}
                            onClick={() =>
                              setActive.mutate({ id: a.id, active: true })
                            }
                            className="rounded p-2 text-dim hover:bg-card-hover hover:text-cream"
                          >
                            <RotateCcw className="h-4 w-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Card>

      <ErrorNote error={setActive.error} />

      {adding && <AddAdminDialog onClose={() => setAdding(false)} />}
    </div>
  );
}

function Th({ children }: { children?: React.ReactNode }) {
  return (
    <th className="px-3 py-2.5 text-xs font-medium uppercase tracking-wide text-dim">
      {children}
    </th>
  );
}

function AddAdminDialog({ onClose }: { onClose: () => void }) {
  const add = useAddPlatformAdmin();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  const badEmail = !EMAIL.test(email.trim());
  const noName = name.trim().length === 0;

  return (
    <Modal title="Add an administrator" onClose={onClose}>
      <div className="space-y-4">
        <p className="rounded-lg border border-warning/40 bg-warning-wash px-3.5 py-2.5 text-xs leading-relaxed text-dim">
          This account will be able to open salons, appoint owners, suspend a
          salon and lift a suspension across{" "}
          <span className="text-cream">every client on the platform</span>. Add
          only people who should hold that.
        </p>

        <div className="space-y-1.5">
          <Label htmlFor="aa-name">Name</Label>
          <Input
            id="aa-name"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="aa-email">Google email</Label>
          <Input
            id="aa-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <p className="text-xs text-dim">
            The exact Google account they will sign in with. There is no
            password and nothing is emailed to them.
          </p>
        </div>

        <ErrorNote error={add.error} />

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={noName || badEmail || add.isPending}
            onClick={() =>
              add.mutate(
                { name: name.trim(), email: email.trim().toLowerCase() },
                { onSuccess: onClose },
              )
            }
          >
            {add.isPending ? "Adding…" : "Add administrator"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
