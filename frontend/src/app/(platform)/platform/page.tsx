"use client";

import { useEffect, useState } from "react";
import {
  Ban,
  ListPlus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  UserPlus,
} from "lucide-react";
import {
  useAppointOwner,
  useFranchiseDetail,
  useFranchises,
  usePlatformMe,
  useProvisionFranchise,
  useSuspendFranchise,
  useUpdateBranchDetails,
  useBranchQuotas,
  useUpdateFranchiseOwner,
  useSetBranchQuota,
  type BranchQuota,
  useUpdateFranchise,
  type FranchiseQuery,
  type FranchiseRow,
} from "@/hooks/use-platform";
import { useDebounced } from "@/hooks/use-debounced";
import { formatDate, formatDateTime, tenureLabel } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorNote, ErrorState } from "@/components/ui/states";
import { OnboardMenuDialog } from "@/components/platform/onboard-menu-dialog";
import {
  RecordCard,
  RecordCardActions,
  RecordCardList,
  RecordFields,
} from "@/components/ui/record-card";

/**
 * Every salon on the platform, and the levers for running them.
 *
 * COUNTS ONLY. How many branches, how many people, whether they have a
 * catalogue, when they last raised a bill. Never a customer, an invoice or a
 * revenue figure - Vylaura tells clients in a signed Addendum that it processes
 * their data only on their instructions, and a screen that browsed their
 * customer lists would make that untrue.
 *
 * BUILT FOR HUNDREDS, NOT A HANDFUL. Searching, filtering and paging all happen
 * on the server: fetching every salon to filter in the browser is a page that
 * gets slower with each one signed. The chips are the point of the screen - out
 * of three hundred salons, the four that need attention are the only ones worth
 * opening, and scrolling to find them is not a workflow.
 */

const PAGE_SIZE = 25;

/** How long since the last bill, at a glance. Nothing about the bill itself. */
function sinceLabel(iso: string | null): { text: string; stale: boolean } {
  if (!iso) return { text: "Never", stale: true };
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return { text: "Today", stale: false };
  if (days === 1) return { text: "Yesterday", stale: false };
  if (days < 14) return { text: `${days} days ago`, stale: false };
  if (days < 60) return { text: `${days} days ago`, stale: true };
  return { text: `${Math.floor(days / 30)} months ago`, stale: true };
}

export default function PlatformPage() {
  const me = usePlatformMe();

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<FranchiseQuery["status"]>(undefined);
  const [sort, setSort] = useState<FranchiseQuery["sort"]>("name");
  const [page, setPage] = useState(1);

  const q = useDebounced(search.trim(), 300);
  const franchises = useFranchises({
    q: q || undefined,
    status,
    sort,
    page,
    pageSize: PAGE_SIZE,
  });

  /* Any change to what is being asked for invalidates the page number: page 4
     of an old result set is usually empty in the new one. */
  useEffect(() => setPage(1), [q, status, sort]);

  const [adding, setAdding] = useState(false);
  const [suspending, setSuspending] = useState<FranchiseRow | null>(null);
  const [appointing, setAppointing] = useState<FranchiseRow | null>(null);
  const [editing, setEditing] = useState<FranchiseRow | null>(null);
  /*
   * Only an id and a name, because this is opened from two places: a row in the
   * table, and the moment a salon is created, when no row exists yet.
   */
  const [importing, setImporting] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const suspend = useSuspendFranchise();

  const rows = franchises.data?.data ?? [];
  const total = franchises.data?.meta.total ?? 0;
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const totals = me.data?.totals;

  return (
    <div className="px-5 py-6 md:px-8">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl text-gold">Salons</h1>
          <p className="mt-0.5 text-sm text-dim">
            Open a salon, appoint its owner, and stop one that is not paying.
          </p>
        </div>
        <Button variant="primary" onClick={() => setAdding(true)}>
          <Plus className="h-4 w-4" />
          Open a salon
        </Button>
      </div>

      {/*
       * WHERE TO LOOK FIRST. These are counted by the same expressions the
       * filters use, so a chip and the rows it opens can never disagree.
       */}
      <div className="mb-4 flex flex-wrap gap-2">
        <Chip
          label="All salons"
          count={totals?.franchises}
          active={status === undefined}
          onClick={() => setStatus(undefined)}
        />
        <Chip
          label="Needs setup"
          hint="Provisioned but no menu, so they cannot bill at all"
          count={totals?.onboarding}
          tone="warning"
          active={status === "onboarding"}
          onClick={() =>
            setStatus(status === "onboarding" ? undefined : "onboarding")
          }
        />
        <Chip
          label="Gone quiet"
          hint="Set up, then no bill for a fortnight"
          count={totals?.quiet}
          tone="warning"
          active={status === "quiet"}
          onClick={() => setStatus(status === "quiet" ? undefined : "quiet")}
        />
        <Chip
          label="Suspended"
          count={totals?.suspended}
          tone="error"
          active={status === "suspended"}
          onClick={() =>
            setStatus(status === "suspended" ? undefined : "suspended")
          }
        />
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[16rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dim" />
          <Input
            className="pl-9"
            placeholder="Search name, GSTIN, phone, branch code or owner email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="pf-sort" className="whitespace-nowrap text-xs">
            Sort
          </Label>
          <Select
            id="pf-sort"
            className="w-auto"
            value={sort}
            onChange={(e) => setSort(e.target.value as FranchiseQuery["sort"])}
          >
            <option value="name">Name</option>
            <option value="activity">Last bill</option>
            <option value="newest">Newest</option>
          </Select>
        </div>
      </div>

      {franchises.isLoading ? (
        <div className="space-y-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : franchises.error ? (
        <ErrorState
          error={franchises.error}
          onRetry={() => franchises.refetch()}
        />
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            title={q || status ? "Nothing matches" : "No salons yet"}
            hint={
              q || status
                ? "Try a different search, or clear the filter above."
                : "Open the first one to get started."
            }
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          {/*
            * PHONE: one card per salon.
            *
            * Suspension and an empty menu are the two things that need acting
            * on, so both stay as badges on the top line where they cannot be
            * scrolled past.
            */}
          <div className="p-3 md:hidden">
            <RecordCardList>
              {rows.map((f) => {
                const since = sinceLabel(f.lastInvoiceAt);
                return (
                  <RecordCard key={f.id}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-cream">{f.name}</span>
                      {f.suspendedAt && (
                        <span className="rounded bg-error-wash px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-error uppercase">
                          Suspended
                        </span>
                      )}
                      {!f.suspendedAt && f.services === 0 && (
                        <span className="rounded bg-warning-wash px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-warning uppercase">
                          No menu
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-dim">
                      {f.gstin ? f.gstin : `Opened ${formatDate(f.createdAt)}`}
                      {f.suspendedReason ? ` · ${f.suspendedReason}` : ""}
                    </p>

                    <RecordFields
                      columns={2}
                      items={[
                        { label: "Branches", value: f.branches },
                        { label: "People", value: f.users },
                        { label: "Services", value: f.services },
                        { label: "Customers", value: f.customers },
                        { label: "With us", value: tenureLabel(f.createdAt) },
                        {
                          label: "Last bill",
                          value: (
                            <span
                              className={since.stale ? "text-warning" : undefined}
                            >
                              {since.text}
                            </span>
                          ),
                        },
                      ]}
                    />

                    <RecordCardActions>
                      <Button size="sm" onClick={() => setImporting(f)}>
                        <ListPlus className="h-4 w-4" />
                        Menu
                      </Button>
                      <Button size="sm" onClick={() => setEditing(f)}>
                        <Pencil className="h-4 w-4" />
                        Edit
                      </Button>
                      <Button size="sm" onClick={() => setAppointing(f)}>
                        <UserPlus className="h-4 w-4" />
                        Owner
                      </Button>
                    </RecordCardActions>

                    {/* Its own row. Suspension is for non-payment, so lifting
                        it happens the moment the money lands and somebody is
                        usually waiting - it should not be one of four
                        equal-width buttons to aim at. */}
                    <div className="mt-2">
                      {f.suspendedAt ? (
                        <Button
                          size="sm"
                          className="w-full"
                          disabled={suspend.isPending}
                          onClick={() =>
                            suspend.mutate({ id: f.id, suspend: false })
                          }
                        >
                          <RotateCcw className="h-4 w-4" />
                          Restore access
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="danger"
                          className="w-full"
                          onClick={() => setSuspending(f)}
                        >
                          <Ban className="h-4 w-4" />
                          Suspend
                        </Button>
                      )}
                    </div>
                  </RecordCard>
                );
              })}
            </RecordCardList>
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[58rem] text-sm">
              <thead>
                <tr className="border-b border-line text-left">
                  <Th>Salon</Th>
                  <Th className="text-right">Branches</Th>
                  <Th className="text-right">People</Th>
                  <Th className="text-right">Services</Th>
                  <Th className="text-right">Customers</Th>
                  <Th>With us</Th>
                  <Th>Last bill</Th>
                  <th className="w-36" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {rows.map((f) => {
                  const since = sinceLabel(f.lastInvoiceAt);
                  return (
                    <tr key={f.id} className="hover:bg-card-hover">
                      <td className="py-2.5 pr-3 pl-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-cream">
                            {f.name}
                          </span>
                          {f.suspendedAt && (
                            <span className="rounded bg-error-wash px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-error">
                              Suspended
                            </span>
                          )}
                          {!f.suspendedAt && f.services === 0 && (
                            <span className="rounded bg-warning-wash px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-warning">
                              No menu
                            </span>
                          )}
                        </div>
                        <span className="block text-xs text-dim">
                          {f.gstin
                            ? f.gstin
                            : `Opened ${formatDate(f.createdAt)}`}
                          {f.suspendedReason ? ` · ${f.suspendedReason}` : ""}
                        </span>
                      </td>
                      <Num>{f.branches}</Num>
                      <Num>{f.users}</Num>
                      <Num>{f.services}</Num>
                      <Num>{f.customers}</Num>
                      <td
                        className="py-2.5 pr-3 text-xs text-dim"
                        title={`Opened ${formatDate(f.createdAt)}`}
                      >
                        {tenureLabel(f.createdAt)}
                      </td>
                      <td
                        className={`py-2.5 pr-3 text-xs ${
                          since.stale ? "text-warning" : "text-dim"
                        }`}
                        title={
                          f.lastInvoiceAt
                            ? formatDateTime(f.lastInvoiceAt)
                            : undefined
                        }
                      >
                        {since.text}
                      </td>
                      <td className="py-2.5 pr-4">
                        <div className="flex items-center justify-end gap-0.5">
                          <IconButton
                            label={
                              f.services === 0
                                ? `Import ${f.name}'s menu - they cannot bill without one`
                                : `Add to ${f.name}'s menu`
                            }
                            highlight={f.services === 0 && !f.suspendedAt}
                            onClick={() => setImporting(f)}
                          >
                            <ListPlus className="h-4 w-4" />
                          </IconButton>
                          <IconButton
                            label={`Edit ${f.name}`}
                            onClick={() => setEditing(f)}
                          >
                            <Pencil className="h-4 w-4" />
                          </IconButton>
                          <IconButton
                            label={`Add an owner to ${f.name}`}
                            onClick={() => setAppointing(f)}
                          >
                            <UserPlus className="h-4 w-4" />
                          </IconButton>
                          {f.suspendedAt ? (
                            /*
                             * A LABELLED BUTTON, NOT AN ICON. Suspension is for
                             * non-payment, so lifting it happens the moment the
                             * money lands and somebody is usually waiting. An
                             * icon that has to be hovered to learn what it does
                             * is the wrong control for the action you most want
                             * to be able to take in a hurry.
                             */
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={suspend.isPending}
                              onClick={() =>
                                suspend.mutate({ id: f.id, suspend: false })
                              }
                            >
                              <RotateCcw className="h-4 w-4" />
                              Restore access
                            </Button>
                          ) : (
                            <IconButton
                              label={`Suspend ${f.name}`}
                              danger
                              onClick={() => setSuspending(f)}
                            >
                              <Ban className="h-4 w-4" />
                            </IconButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {total > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-dim">
          <span>
            {total === 1 ? "1 salon" : `${total} salons`}
            {lastPage > 1 ? ` · page ${page} of ${lastPage}` : ""}
          </span>
          {lastPage > 1 && (
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={page >= lastPage}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </div>
      )}

      <ErrorNote error={suspend.error} />

      {adding && (
        <ProvisionDialog
          onClose={() => setAdding(false)}
          /*
           * A salon with no menu cannot raise one bill, so opening one leads
           * straight into loading their price list rather than ending on a
           * congratulation and leaving the job half done.
           */
          onOpened={(f) => {
            setAdding(false);
            setImporting(f);
          }}
        />
      )}

      {suspending && (
        <SuspendDialog
          franchise={suspending}
          onClose={() => setSuspending(null)}
        />
      )}

      {appointing && (
        <AppointOwnerDialog
          franchise={appointing}
          onClose={() => setAppointing(null)}
        />
      )}

      {importing && (
        <OnboardMenuDialog
          franchiseId={importing.id}
          franchiseName={importing.name}
          onClose={() => setImporting(null)}
        />
      )}

      {editing && (
        <EditDetailsDialog
          franchise={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function Th({
  children,
  className = "",
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <th
      className={`px-3 py-2.5 text-xs font-medium uppercase tracking-wide text-dim ${className}`}
    >
      {children}
    </th>
  );
}

function Num({ children }: { children: React.ReactNode }) {
  return (
    <td className="tabular py-2.5 pr-3 text-right text-cream">{children}</td>
  );
}

function IconButton({
  label,
  children,
  onClick,
  disabled,
  danger,
  highlight,
}: {
  label: string;
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** Draws the eye to the one action an unfinished salon actually needs. */
  highlight?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`rounded p-2 disabled:opacity-40 ${
        highlight ? "text-warning" : "text-dim"
      } ${
        danger
          ? "hover:bg-error-wash hover:text-error"
          : "hover:bg-card-hover hover:text-cream"
      }`}
    >
      {children}
    </button>
  );
}

function Chip({
  label,
  hint,
  count,
  active,
  tone,
  onClick,
}: {
  label: string;
  hint?: string;
  count?: number;
  active: boolean;
  tone?: "warning" | "error";
  onClick: () => void;
}) {
  /* A zero is worth showing rather than hiding: "Gone quiet 0" is the answer to
     the question the chip exists to ask. */
  const idle =
    count && tone === "error"
      ? "border-error/40 text-error"
      : count && tone === "warning"
        ? "border-warning/40 text-warning"
        : "border-line text-dim";

  return (
    <button
      type="button"
      title={hint}
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-lg border px-3 py-1.5 text-xs transition-colors ${
        active
          ? "border-gold bg-gold-wash text-gold"
          : `${idle} hover:bg-card-hover`
      }`}
    >
      {label}
      {count !== undefined && (
        <span className="tabular ml-1.5 font-medium">{count}</span>
      )}
    </button>
  );
}

function ProvisionDialog({
  onClose,
  onOpened,
}: {
  onClose: () => void;
  onOpened: (franchise: { id: string; name: string }) => void;
}) {
  const provision = useProvisionFranchise();

  const [name, setName] = useState("");
  const [gstin, setGstin] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [branchName, setBranchName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");

  const codeOk = /^[A-Z0-9]{2,10}$/.test(code);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail.trim());
  const ready =
    name.trim() && codeOk && branchName.trim() && ownerName.trim() && emailOk;

  return (
    <Modal title="Open a salon" onClose={onClose} wide>
      <div className="space-y-5">
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-dim">
            The business
          </h3>
          <Field label="Business name" id="pf-name">
            <Input
              id="pf-name"
              value={name}
              autoFocus
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field
            label="GSTIN"
            id="pf-gstin"
            hint="Optional. Plenty of salons are below the registration threshold."
          >
            <Input
              id="pf-gstin"
              value={gstin}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
            />
          </Field>
          <Field label="Registered address" id="pf-address">
            <Input
              id="pf-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </Field>
          <Field label="Business phone" id="pf-phone">
            <Input
              id="pf-phone"
              className="tabular"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </Field>
        </section>

        <section className="space-y-3 border-t border-line pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-dim">
            Its first branch
          </h3>
          <Field
            label="Branch code"
            id="pf-code"
            hint={
              code && !codeOk
                ? "Two to ten characters, capitals and digits only."
                : "PERMANENT. This becomes the invoice-number prefix, e.g. MUM01-000123, and every bill this branch ever raises carries it."
            }
          >
            <Input
              id="pf-code"
              className="tabular"
              maxLength={10}
              placeholder="MUM01"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
          </Field>
          <Field label="Branch name" id="pf-branch">
            <Input
              id="pf-branch"
              value={branchName}
              placeholder="Main Branch"
              onChange={(e) => setBranchName(e.target.value)}
            />
          </Field>
        </section>

        <section className="space-y-3 border-t border-line pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-dim">
            Its owner
          </h3>
          <Field label="Owner name" id="pf-owner">
            <Input
              id="pf-owner"
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
            />
          </Field>
          <Field
            label="Owner's Google email"
            id="pf-email"
            hint="This IS the invitation. They sign in with this Google account and nothing else."
          >
            <Input
              id="pf-email"
              type="email"
              value={ownerEmail}
              onChange={(e) => setOwnerEmail(e.target.value)}
            />
          </Field>
        </section>

        <p className="rounded-lg border border-gold/30 bg-gold-wash px-3.5 py-2.5 text-xs text-dim">
          The salon opens with the three standard membership tiers, which its
          owner can rename and reprice. No menu is invented for them, because a
          wrong price that looks deliberate gets charged to a real customer:{" "}
          <span className="text-cream">
            you will be asked for their price list next
          </span>
          , and they can change any of it later.
        </p>

        <ErrorNote error={provision.error} />

        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!ready || provision.isPending}
            onClick={() =>
              provision.mutate(
                {
                  franchiseName: name.trim(),
                  gstin: gstin.trim() || null,
                  address: address.trim() || null,
                  phone: phone.trim() || null,
                  branch: { code: code.trim(), name: branchName.trim() },
                  owner: { name: ownerName.trim(), email: ownerEmail.trim() },
                },
                { onSuccess: (result) => onOpened(result.franchise) },
              )
            }
          >
            {provision.isPending ? "Opening…" : "Open salon"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function SuspendDialog({
  franchise,
  onClose,
}: {
  franchise: FranchiseRow;
  onClose: () => void;
}) {
  const suspend = useSuspendFranchise();
  const [reason, setReason] = useState("");

  return (
    <Modal title={`Suspend ${franchise.name}?`} onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-lg border border-error/40 bg-error-wash px-3.5 py-2.5">
          <p className="text-sm font-medium text-cream">
            Nobody at this salon will be able to sign in
          </p>
          <p className="mt-1 text-xs text-dim">
            All {franchise.users} of them, from their next request. Their
            accounts are untouched and everyone returns exactly as they were the
            moment you lift it.
          </p>
        </div>

        <p className="text-xs text-dim">
          Nothing is deleted. Their {franchise.customers} customer records and
          every bill they have raised stay exactly as they are.
        </p>

        {/* The reversal is the point of using suspension rather than anything
            harsher, so say where it is rather than leaving it to be found. */}
        <p className="text-xs text-dim">
          When they pay, <span className="text-cream">Restore access</span> on
          their row puts everyone back. The suspended salons are one click away
          under the Suspended filter.
        </p>

        <Field
          label="Why"
          id="sp-reason"
          hint="Recorded against the salon, so whoever looks at this next knows."
        >
          <Input
            id="sp-reason"
            autoFocus
            value={reason}
            placeholder="Non-payment, invoice #124"
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>

        <ErrorNote error={suspend.error} />

        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={reason.trim().length < 3 || suspend.isPending}
            onClick={() =>
              suspend.mutate(
                { id: franchise.id, suspend: true, reason: reason.trim() },
                { onSuccess: onClose },
              )
            }
          >
            {suspend.isPending ? "Suspending…" : "Suspend salon"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function AppointOwnerDialog({
  franchise,
  onClose,
}: {
  franchise: FranchiseRow;
  onClose: () => void;
}) {
  const appoint = useAppointOwner();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  return (
    <Modal title={`Add an owner to ${franchise.name}`} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-dim">
          A second Super Owner. This is the way back when the first one loses
          access to their Google account, and it is deliberately something a
          salon cannot do for itself.
        </p>

        <Field label="Name" id="ao-name">
          <Input
            id="ao-name"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Google email" id="ao-email">
          <Input
            id="ao-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>

        <ErrorNote error={appoint.error} />

        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!name.trim() || !emailOk || appoint.isPending}
            onClick={() =>
              appoint.mutate(
                {
                  franchiseId: franchise.id,
                  name: name.trim(),
                  email: email.trim(),
                },
                { onSuccess: onClose },
              )
            }
          >
            {appoint.isPending ? "Adding…" : "Add owner"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function Field({
  label,
  id,
  hint,
  children,
}: {
  label: string;
  id: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-dim">{hint}</p>}
    </div>
  );
}

/**
 * Editing a salon's particulars, for when they ask us to.
 *
 * Configuration only: business name, GSTIN, address, phone, and the same for
 * each branch. Nothing here reaches their customers, bills or revenue.
 *
 * The branch CODE is shown but not editable, by anybody. It is the
 * invoice-number prefix and every bill that branch has ever raised carries it -
 * changing it would orphan the numbering of their whole history.
 */
function EditDetailsDialog({
  franchise,
  onClose,
}: {
  franchise: FranchiseRow;
  onClose: () => void;
}) {
  const detail = useFranchiseDetail(franchise.id);
  const updateFranchise = useUpdateFranchise();
  const updateBranch = useUpdateBranchDetails();

  const [name, setName] = useState(franchise.name);
  const [gstin, setGstin] = useState(franchise.gstin ?? "");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState(franchise.phone ?? "");
  const [loaded, setLoaded] = useState(false);
  const [saved, setSaved] = useState(false);

  /* The list gives name, GSTIN and phone; the address only comes with the
     detail call, so fill it in once that lands. */
  if (detail.data && !loaded) {
    setAddress(detail.data.address ?? "");
    setName(detail.data.name);
    setGstin(detail.data.gstin ?? "");
    setPhone(detail.data.phone ?? "");
    setLoaded(true);
  }

  return (
    <Modal title={`Edit ${franchise.name}`} onClose={onClose} wide>
      <div className="space-y-5">
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-dim">
            The business
          </h3>
          <Field label="Business name" id="ed-name">
            <Input
              id="ed-name"
              value={name}
              autoFocus
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label="GSTIN" id="ed-gstin" hint="Optional.">
            <Input
              id="ed-gstin"
              value={gstin}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
            />
          </Field>
          <Field label="Registered address" id="ed-address">
            <Input
              id="ed-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </Field>
          <Field label="Phone" id="ed-phone">
            <Input
              id="ed-phone"
              className="tabular"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </Field>

          <ErrorNote error={updateFranchise.error} />

          <div className="flex items-center gap-3">
            <Button
              variant="primary"
              disabled={!name.trim() || updateFranchise.isPending}
              onClick={() => {
                setSaved(false);
                updateFranchise.mutate(
                  {
                    id: franchise.id,
                    patch: {
                      name: name.trim(),
                      gstin: gstin.trim() || null,
                      address: address.trim() || null,
                      phone: phone.trim() || null,
                    },
                  },
                  { onSuccess: () => setSaved(true) },
                );
              }}
            >
              {updateFranchise.isPending ? "Saving…" : "Save business details"}
            </Button>
            {saved && <span className="text-sm text-success">Saved</span>}
          </div>
        </section>

        <section className="space-y-3 border-t border-line pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-dim">
            Its branches
          </h3>

          {detail.isLoading ? (
            <Skeleton className="h-20 w-full" />
          ) : (
            (detail.data?.branches ?? [])
              .filter((b) => !b.isArchived)
              .map((b) => (
                <BranchRow
                  key={b.id}
                  franchiseId={franchise.id}
                  branch={b}
                  onSave={(patch) =>
                    updateBranch.mutate({
                      franchiseId: franchise.id,
                      branchId: b.id,
                      patch,
                    })
                  }
                  isPending={updateBranch.isPending}
                />
              ))
          )}

          <ErrorNote error={updateBranch.error} />
        </section>

        <WhatsappQuotaSection franchiseId={franchise.id} />

        <section className="border-t border-line pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-dim">
            Who runs it
          </h3>
          {detail.isLoading ? (
            <Skeleton className="mt-2 h-12 w-full" />
          ) : (
            <ul className="mt-2 space-y-2">
              {(detail.data?.owners ?? []).map((o) => (
                <OwnerRow key={o.id} franchiseId={franchise.id} owner={o} />
              ))}
            </ul>
          )}
        </section>

        <div className="flex justify-end">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function BranchRow({
  branch,
  onSave,
  isPending,
}: {
  franchiseId: string;
  branch: { id: string; code: string; name: string };
  onSave: (patch: { name: string }) => void;
  isPending: boolean;
}) {
  const [name, setName] = useState(branch.name);
  const dirty = name.trim() !== branch.name && name.trim().length > 0;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* Shown, never editable: it is the invoice-number prefix. */}
      <span className="tabular w-20 text-sm font-medium text-dim">
        {branch.code}
      </span>
      <Input
        className="min-w-0 flex-1"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Button
        variant="ghost"
        disabled={!dirty || isPending}
        onClick={() => onSave({ name: name.trim() })}
      >
        Save
      </Button>
    </div>
  );
}

/**
 * THE WHATSAPP MARKETING ALLOWANCE, AND ONLY VYLAURA MAY CHANGE IT.
 *
 * Marketing messages cost real money at Meta and are billed on to the salon
 * beyond the included allowance. This used to sit in the branch settings a
 * salon edits itself, validated up to 100,000, so the party paying the overage
 * could raise their own ceiling. It lives here now.
 *
 * Usage is shown BESIDE the quota, never on its own. The decision to raise a
 * ceiling depends entirely on what has been used against it, and the month runs
 * in salon time so it matches the boundary that actually refuses a send.
 */
function WhatsappQuotaSection({ franchiseId }: { franchiseId: string }) {
  const quotas = useBranchQuotas(franchiseId);
  const setQuota = useSetBranchQuota();

  return (
    <section className="space-y-3 border-t border-line pt-4">
      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-dim">
          WhatsApp marketing allowance
        </h3>
        <p className="pt-1 text-xs text-dim">
          Messages used this calendar month, in salon time. The salon cannot
          change these.
        </p>
      </div>

      {quotas.isLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : (
        (quotas.data ?? []).map((b) => (
          <QuotaRow
            key={b.id}
            branch={b}
            isPending={setQuota.isPending}
            onSave={(monthlyMarketingCap) =>
              setQuota.mutate({ franchiseId, branchId: b.id, monthlyMarketingCap })
            }
          />
        ))
      )}

      <ErrorNote error={quotas.error ?? setQuota.error} />
    </section>
  );
}

function QuotaRow({
  branch,
  onSave,
  isPending,
}: {
  branch: BranchQuota;
  onSave: (cap: number) => void;
  isPending: boolean;
}) {
  const [value, setValue] = useState(String(branch.quota));
  const parsed = Number(value);
  /* Zero is valid and is not a mistake: it means no marketing at all, which is
     the right state for a salon in a payment dispute. */
  const isValid = Number.isInteger(parsed) && parsed >= 0 && parsed <= 100_000;
  const changed = String(branch.quota) !== value;

  const fraction = branch.quota > 0 ? branch.used / branch.quota : 1;
  const atCeiling = branch.quota > 0 && branch.used >= branch.quota;

  return (
    <div className="rounded-lg border border-line px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-cream">
          <span className="font-mono text-xs text-dim">{branch.code}</span>{" "}
          {branch.name}
        </span>
        <span
          className={
            atCeiling
              ? "text-sm font-medium text-error"
              : fraction >= 0.75
                ? "text-sm font-medium text-warning"
                : "text-sm text-dim"
          }
        >
          {branch.used} / {branch.quota} used
          {atCeiling && " · at ceiling"}
        </span>
      </div>

      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-line">
        <div
          className={
            atCeiling
              ? "h-full rounded-full bg-error"
              : fraction >= 0.75
                ? "h-full rounded-full bg-warning"
                : "h-full rounded-full bg-gold"
          }
          style={{ width: `${Math.min(100, Math.round(fraction * 100))}%` }}
        />
      </div>

      <div className="mt-3 flex items-center gap-2">
        <input
          type="number"
          min={0}
          max={100000}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label={`Monthly allowance for ${branch.name}`}
          className="w-32 rounded-lg border border-line bg-bg px-3 py-2 text-sm text-cream"
        />
        <Button
          variant="ghost"
          disabled={!isValid || !changed || isPending}
          onClick={() => onSave(parsed)}
        >
          {isPending ? "Saving…" : "Set allowance"}
        </Button>
      </div>
    </div>
  );
}

/**
 * One Super Owner, with their sign-in address editable.
 *
 * THE EMAIL IS THE CREDENTIAL. There is no password, so saving a new address
 * here moves access from one Google account to another - which is the point:
 * it is how a salon set up under a placeholder address is handed to its real
 * owner, and how an owner who changes Google account gets back in. Without it
 * the only remedy is a hand-written UPDATE against production.
 *
 * Behind a deliberate "Change" click rather than an always-open field. Nothing
 * else on this screen hands somebody access to a business, and an input that
 * can do that should not be one stray keystroke away.
 */
function OwnerRow({
  franchiseId,
  owner,
}: {
  franchiseId: string;
  owner: { id: string; name: string; email: string; hasSignedIn: boolean; isActive: boolean };
}) {
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState(owner.email);
  const [name, setName] = useState(owner.name);
  const update = useUpdateFranchiseOwner();

  const changed = email.trim() !== owner.email || name.trim() !== owner.name;
  const emailLooksValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  if (!editing) {
    return (
      <li className="flex flex-wrap items-center justify-between gap-2 text-sm text-dim">
        <span>
          <span className="text-cream">{owner.name}</span> · {owner.email}
          {!owner.hasSignedIn && " · never signed in"}
          {!owner.isActive && " · deactivated"}
        </span>
        <Button variant="ghost" onClick={() => setEditing(true)}>
          Change
        </Button>
      </li>
    );
  }

  return (
    <li className="space-y-2 rounded-lg border border-line px-3 py-3">
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-label="Owner name"
        className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-cream"
      />
      <input
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        aria-label="Owner's Google email"
        className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-cream"
      />
      <p className="text-xs text-dim">
        This is the address they sign in with. Changing it hands access to that
        Google account and takes it from the current one. They will be signed
        out and must sign in again with the new address.
      </p>

      <ErrorNote error={update.error} />

      <div className="flex items-center gap-2">
        <Button
          disabled={!changed || !emailLooksValid || update.isPending}
          onClick={() =>
            update.mutate(
              {
                franchiseId,
                userId: owner.id,
                patch: {
                  ...(name.trim() !== owner.name ? { name: name.trim() } : {}),
                  ...(email.trim() !== owner.email ? { email: email.trim() } : {}),
                },
              },
              { onSuccess: () => setEditing(false) },
            )
          }
        >
          {update.isPending ? "Saving…" : "Save"}
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            setEmail(owner.email);
            setName(owner.name);
            setEditing(false);
          }}
        >
          Cancel
        </Button>
      </div>
    </li>
  );
}
