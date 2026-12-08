"use client";

import { useState } from "react";
import { Crown, Plus, Scissors, Sparkles, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatDate, formatMoney, formatPhone } from "@/lib/format";
import { can, useMe } from "@/hooks/use-me";
import {
  useCancelMembership,
  useCreatePlan,
  useDeletePlan,
  useMemberships,
  useMembershipPlans,
  useUpdatePlan,
} from "@/hooks/use-memberships";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Input, Label } from "@/components/ui/field";
import { SkeletonRows } from "@/components/ui/skeleton";
import { EmptyState, ErrorNote, ErrorState } from "@/components/ui/states";
import {
  RecordCard,
  RecordCardActions,
  RecordCardHeader,
  RecordCardList,
  RecordFields,
} from "@/components/ui/record-card";
import { FieldError } from "@/components/services/service-dialog";
import {
  TIER_LABEL,
  TIER_STYLE,
  type MembershipPlan,
  type MembershipStatus,
  type PlanPatch,
} from "@/types/membership";

type Tab = "members" | "plans";

const STATUS_STYLE: Record<MembershipStatus, string> = {
  active: "border-success/35 bg-success-wash text-success",
  expired: "border-line bg-card-hover text-dim",
  cancelled: "border-error/40 bg-error-wash text-error",
};

export default function MembershipsPage() {
  const { data: me } = useMe();
  const canManage = can(me, "membership.manage");

  const [tab, setTab] = useState<Tab>("members");
  const [status, setStatus] = useState<MembershipStatus | undefined>("active");
  const [editing, setEditing] = useState<MembershipPlan | null>(null);

  const plans = useMembershipPlans(true);
  const members = useMemberships(status);
  const updatePlan = useUpdatePlan();
  const deletePlan = useDeletePlan();
  const createPlan = useCreatePlan();
  const [offering, setOffering] = useState<"silver" | "gold" | "royal" | null>(null);
  const cancel = useCancelMembership();

  return (
    <div className="px-5 py-6 md:px-8">
      <PageHeader
        title="Memberships"
        subtitle="Three tiers, 60 days each, sold at the counter"
      />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="flex gap-2">
          {(["members", "plans"] as Tab[]).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tab === t}
              onClick={() => setTab(t)}
              className={cn(
                "rounded-lg px-4 py-2 text-sm font-medium capitalize transition-colors",
                tab === t
                  ? "bg-gold-wash text-gold"
                  : "text-dim hover:bg-card-hover hover:text-cream",
              )}
            >
              {t === "plans" ? "Tiers" : t}
            </button>
          ))}
        </div>

        {tab === "members" && (
          <div className="flex gap-1.5">
            {(
              [
                ["active", "Active"],
                ["expired", "Expired"],
                ["cancelled", "Cancelled"],
                [undefined, "All"],
              ] as [MembershipStatus | undefined, string][]
            ).map(([value, label]) => (
              <button
                key={label}
                type="button"
                aria-pressed={status === value}
                onClick={() => setStatus(value)}
                className={cn(
                  "rounded-lg border px-3 py-2 text-sm transition-colors",
                  status === value
                    ? "border-gold/45 bg-gold-wash text-gold"
                    : "border-line text-dim hover:text-cream",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {tab === "members" ? (
        <Card className="overflow-hidden">
          {members.isLoading ? (
            <SkeletonRows rows={6} />
          ) : members.error ? (
            <ErrorState error={members.error} onRetry={() => members.refetch()} />
          ) : (members.data?.length ?? 0) === 0 ? (
            <EmptyState
              title="No memberships here"
              hint="Memberships are sold on the billing screen. Add one from the Memberships tab, alongside services and products."
            />
          ) : (
            <>
            {/*
              * PHONE: one card per member.
              *
              * Benefits left is the field a receptionist is actually looking
              * up - "how many haircuts do they have?" - so it gets its own
              * full-width line rather than a narrow column.
              */}
            <div className="p-3 md:hidden">
              <RecordCardList>
                {members.data!.map((m) => (
                  <RecordCard key={m.id}>
                    <RecordCardHeader
                      title={m.customerName}
                      subtitle={formatPhone(m.customerPhone)}
                      trailing={
                        <Badge className={TIER_STYLE[m.tier]}>
                          {TIER_LABEL[m.tier]}
                        </Badge>
                      }
                    />

                    {/* What is left, not just that they hold one - it is the
                        only thing a receptionist can act on. */}
                    {m.status === "active" && (
                      <div className="mt-2.5 text-xs text-dim">
                        <BenefitsLeft membership={m} />
                      </div>
                    )}

                    <RecordFields
                      columns={3}
                      items={[
                        { label: "Started", value: formatDate(m.startDate) },
                        { label: "Ends", value: formatDate(m.endDate) },
                        {
                          label: "Status",
                          value: (
                            <Badge className={STATUS_STYLE[m.status]}>
                              {m.status}
                            </Badge>
                          ),
                        },
                      ]}
                    />

                    {canManage && m.status === "active" && (
                      <RecordCardActions>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={cancel.isPending}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Cancel ${m.customerName}'s ${m.planName} membership? Unused benefits are lost.`,
                              )
                            ) {
                              cancel.mutate(m.id);
                            }
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                          Cancel membership
                        </Button>
                      </RecordCardActions>
                    )}
                  </RecordCard>
                ))}
              </RecordCardList>
            </div>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[52rem] text-sm">
                <thead>
                  <tr className="border-b border-line text-left">
                    <Th>Customer</Th>
                    <Th>Tier</Th>
                    <Th>Benefits left</Th>
                    <Th>Started</Th>
                    <Th>Ends</Th>
                    <Th>Status</Th>
                    {canManage && <th className="w-14" />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {members.data!.map((m) => (
                    <tr key={m.id} className="hover:bg-card-hover">
                      <td className="py-3 pr-3 pl-4">
                        <span className="block font-medium text-cream">
                          {m.customerName}
                        </span>
                        <span className="tabular block text-xs text-dim">
                          {formatPhone(m.customerPhone)}
                        </span>
                      </td>
                      <td className="py-3 pr-3">
                        <Badge className={TIER_STYLE[m.tier]}>
                          {TIER_LABEL[m.tier]}
                        </Badge>
                      </td>
                      {/* What is left, not just that they hold one - it is the
                          only thing a receptionist can act on. */}
                      <td className="py-3 pr-3 text-xs text-dim">
                        {m.status === "active" ? (
                          <BenefitsLeft membership={m} />
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="py-3 pr-3 text-dim">
                        {formatDate(m.startDate)}
                      </td>
                      <td className="py-3 pr-3 text-dim">
                        {formatDate(m.endDate)}
                      </td>
                      <td className="py-3 pr-3">
                        <Badge className={STATUS_STYLE[m.status]}>
                          {m.status}
                        </Badge>
                      </td>
                      {canManage && (
                        <td className="py-3 pr-4">
                          {m.status === "active" && (
                            <button
                              type="button"
                              aria-label={`Cancel membership for ${m.customerName}`}
                              disabled={cancel.isPending}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Cancel ${m.customerName}'s ${m.planName} membership? Unused benefits are lost.`,
                                  )
                                ) {
                                  cancel.mutate(m.id);
                                }
                              }}
                              className="rounded p-2 text-dim hover:bg-error-wash hover:text-error"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </Card>
      ) : plans.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="h-80" />
          ))}
        </div>
      ) : plans.error ? (
        <Card>
          <ErrorState error={plans.error} onRetry={() => plans.refetch()} />
        </Card>
      ) : (
        <div className="grid items-end gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {plans.data!.map((plan) => (
            <TierCard
              key={plan.id}
              plan={plan}
              canManage={canManage}
              onEdit={() => setEditing(plan)}
              onWithdraw={() => {
                if (
                  window.confirm(
                    `Withdraw ${plan.name} from sale? Existing members keep what they paid for.`,
                  )
                ) {
                  deletePlan.mutate(plan.id);
                }
              }}
            />
          ))}

          {/*
            OFFERING A TIER THE SALON DOES NOT CURRENTLY SELL.
            Withdrawing a tier is a soft delete and only three tiers exist, so
            without this a salon that withdrew Silver could never sell Silver
            again - the screen had Edit and Withdraw but no way back. The server
            resurrects the withdrawn row rather than inserting beside it.
          */}
          {canManage
            && (["silver", "gold", "royal"] as const)
              .filter((t) => !plans.data!.some((p) => p.tier === t))
              .map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setOffering(tier)}
                  className="flex h-full min-h-56 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line text-dim transition-colors hover:border-gold/50 hover:text-cream"
                >
                  <Plus className="h-6 w-6" />
                  <span className="text-sm font-medium">
                    Offer {TIER_LABEL[tier]}
                  </span>
                  <span className="px-6 text-center text-xs text-dim">
                    Not currently sold. Set a price now and adjust its benefits
                    afterwards.
                  </span>
                </button>
              ))}
        </div>
      )}

      {offering && (
        <OfferTierDialog
          tier={offering}
          onClose={() => setOffering(null)}
          isPending={createPlan.isPending}
          error={createPlan.error}
          onSave={(input) =>
            createPlan.mutate(input, { onSuccess: () => setOffering(null) })
          }
        />
      )}

      {editing && (
        <TierDialog
          plan={editing}
          isPending={updatePlan.isPending}
          error={updatePlan.error}
          onClose={() => {
            setEditing(null);
            updatePlan.reset();
          }}
          onSave={(patch) =>
            updatePlan.mutate(
              { id: editing.id, patch },
              { onSuccess: () => setEditing(null) },
            )
          }
        />
      )}
    </div>
  );
}

function BenefitsLeft({
  membership,
}: {
  membership: {
    haircutsRemaining: number;
    standardPicksRemaining: number;
    premiumPicksRemaining: number;
    billDiscountUsed: boolean;
    billDiscountAmount: string;
  };
}) {
  const parts = [
    membership.haircutsRemaining > 0
      ? `${membership.haircutsRemaining} haircut${membership.haircutsRemaining === 1 ? "" : "s"}`
      : null,
    membership.standardPicksRemaining > 0
      ? `${membership.standardPicksRemaining} standard`
      : null,
    membership.premiumPicksRemaining > 0
      ? `${membership.premiumPicksRemaining} premium`
      : null,
    /* Only Royal carries the one-time bill benefit. Showing it unconditionally
       advertised a benefit Silver and Gold members were never sold. */
    Number(membership.billDiscountAmount) > 0 && !membership.billDiscountUsed
      ? "bill benefit"
      : null,
  ].filter(Boolean);

  if (parts.length === 0) return <span className="text-dim">All used</span>;
  return <span className="text-cream">{parts.join(" · ")}</span>;
}

/**
 * A tier card.
 *
 * All three get the same premium treatment. These screens are used by the
 * salon's own staff, not by customers, so there is nothing to upsell here -
 * a plainer Silver next to a gilded Gold just looked like a bug. Royal sits
 * slightly raised as the top tier, which also balances the row of three.
 */
function TierCard({
  plan,
  canManage,
  onEdit,
  onWithdraw,
}: {
  plan: MembershipPlan;
  canManage: boolean;
  onEdit: () => void;
  onWithdraw: () => void;
}) {
  const isRoyal = plan.tier === "royal";
  const picks = plan.premiumPicks > 0 ? plan.premiumPicks : plan.standardPicks;
  const pickWord = plan.premiumPicks > 0 ? "premium benefit" : "benefit";

  const ACCENT: Record<string, { icon: string; ring: string; glow: string }> = {
    silver: {
      icon: "text-[#c8cdd4]",
      ring: "border-[#9aa3ad]/45",
      glow: "linear-gradient(160deg, rgba(200,205,212,0.10) 0%, rgba(200,205,212,0.02) 45%, rgba(0,0,0,0) 75%)",
    },
    gold: {
      icon: "text-gold",
      ring: "border-gold/45",
      glow: "linear-gradient(160deg, rgba(212,175,55,0.14) 0%, rgba(212,175,55,0.03) 45%, rgba(0,0,0,0) 75%)",
    },
    royal: {
      icon: "text-[#c9a4f0]",
      ring: "border-[#a06cd5]/45",
      glow: "linear-gradient(160deg, rgba(160,108,213,0.16) 0%, rgba(160,108,213,0.04) 45%, rgba(0,0,0,0) 75%)",
    },
  };
  const accent = ACCENT[plan.tier]!;

  return (
    <Card
      className={cn(
        "flex flex-col p-6",
        accent.ring,
        !plan.isActive && "opacity-55",
        // The top tier sits a little proud, which reads as a hierarchy and
        // keeps a row of three from looking flat.
        isRoyal && "xl:-mt-4 xl:pb-9",
      )}
      style={{ backgroundImage: accent.glow }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          {isRoyal ? (
            <Crown className={cn("h-5 w-5", accent.icon)} aria-hidden="true" />
          ) : plan.tier === "gold" ? (
            <Sparkles className={cn("h-5 w-5", accent.icon)} aria-hidden="true" />
          ) : (
            <Scissors className={cn("h-5 w-5", accent.icon)} aria-hidden="true" />
          )}
          <h2 className="font-display text-3xl font-semibold tracking-wide text-cream">
            {TIER_LABEL[plan.tier]}
          </h2>
        </div>

        {canManage && plan.isActive && (
          <button
            type="button"
            aria-label={`Withdraw ${plan.name}`}
            onClick={onWithdraw}
            className="rounded p-1.5 text-dim hover:bg-error-wash hover:text-error"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <p className="tabular mt-3 text-4xl font-bold text-gold">
        {formatMoney(plan.price)}
      </p>
      <p className="mt-0.5 text-[0.7rem] tracking-[0.18em] text-gold/75 uppercase">
        {plan.durationDays} days
      </p>

      <ul className="mt-5 flex-1 space-y-2.5 border-t border-line-soft pt-4 text-sm">
        <li className="flex gap-2.5 text-cream">
          <span aria-hidden="true">✂️</span>
          <span>
            <span className="font-semibold">{plan.freeHaircuts}</span> free basic
            haircut{plan.freeHaircuts === 1 ? "" : "s"}
          </span>
        </li>
        {picks > 0 && (
          <li className="flex gap-2.5 text-cream">
            <span aria-hidden="true">🎁</span>
            <span>
              Pick any <span className="font-semibold">{picks}</span> {pickWord}
              {picks === 1 ? "" : "s"}
            </span>
          </li>
        )}
        {Number(plan.billDiscountAmount) > 0 && (
          <li className="flex gap-2.5 text-cream">
            <span aria-hidden="true">💎</span>
            <span>
              <span className="font-semibold">
                {formatMoney(plan.billDiscountAmount)}
              </span>{" "}
              off a {formatMoney(plan.billDiscountMinTotal)}+ bill, once
            </span>
          </li>
        )}
      </ul>

      <div className="mt-4 space-y-1 border-t border-line-soft pt-3 text-xs text-dim">
        <p className="tabular">
          Covers up to {formatMoney(plan.haircutAllowance)} a haircut ·{" "}
          {formatMoney(
            plan.premiumPicks > 0
              ? plan.premiumAllowance
              : plan.standardAllowance,
          )}{" "}
          a pick
        </p>
        <p className="tabular">
          {plan.activeMembers} active member
          {plan.activeMembers === 1 ? "" : "s"}
        </p>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {!plan.isActive && (
          <Badge className="border-line bg-card-hover text-dim">
            Withdrawn from sale
          </Badge>
        )}
        {canManage && plan.isActive && (
          <Button size="sm" className="ml-auto" onClick={onEdit}>
            Edit tier
          </Button>
        )}
      </div>
    </Card>
  );
}

const MONEY = /^\d+(\.\d{1,2})?$/;

/**
 * Edits a whole tier.
 *
 * The salon should be able to reprice an offer, change how many haircuts it
 * carries, or retune an allowance without asking a developer - that was the
 * explicit ask, and a tier that can only be half-edited just moves the phone
 * call rather than removing it.
 *
 * Two things are deliberately not here. The TIER is the row's identity and
 * renaming Gold to Silver would relabel every membership sold under it. And
 * nothing edited here touches an existing member: benefit counts are copied
 * onto a membership when it is bought, so today's change applies to tomorrow's
 * sales only.
 */
function TierDialog({
  plan,
  onClose,
  onSave,
  isPending,
  error,
}: {
  plan: MembershipPlan;
  onClose: () => void;
  onSave: (patch: PlanPatch) => void;
  isPending: boolean;
  error: unknown;
}) {
  const [price, setPrice] = useState(plan.price);
  const [days, setDays] = useState(String(plan.durationDays));
  const [haircuts, setHaircuts] = useState(String(plan.freeHaircuts));
  const [standardPicks, setStandardPicks] = useState(String(plan.standardPicks));
  const [premiumPicks, setPremiumPicks] = useState(String(plan.premiumPicks));
  const [haircutAllowance, setHaircutAllowance] = useState(plan.haircutAllowance);
  const [standardAllowance, setStandardAllowance] = useState(plan.standardAllowance);
  const [premiumAllowance, setPremiumAllowance] = useState(plan.premiumAllowance);
  const [billAmount, setBillAmount] = useState(plan.billDiscountAmount);
  const [billMin, setBillMin] = useState(plan.billDiscountMinTotal);
  const [percent, setPercent] = useState(plan.discountPercent ?? "0");
  const [touched, setTouched] = useState(false);

  const badMoney = (v: string) => !MONEY.test(v);
  const badCount = (v: string, max: number) => {
    const n = Number(v);
    return !Number.isInteger(n) || n < 0 || n > max;
  };

  const invalid =
    badMoney(price) ||
    badCount(days, 730) ||
    Number(days) < 1 ||
    badCount(haircuts, 20) ||
    badCount(standardPicks, 20) ||
    badCount(premiumPicks, 20) ||
    badMoney(haircutAllowance) ||
    badMoney(standardAllowance) ||
    badMoney(premiumAllowance) ||
    badMoney(billAmount) ||
    badMoney(billMin);

  const money = (
    id: string,
    labelText: string,
    v: string,
    set: (x: string) => void,
    hint?: string,
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{labelText}</Label>
      <Input
        id={id}
        inputMode="decimal"
        className="tabular"
        value={v}
        onChange={(e) => {
          set(e.target.value);
          setTouched(true);
        }}
      />
      {touched && badMoney(v) ? (
        <FieldError message="e.g. 299 or 299.00" />
      ) : hint ? (
        <p className="text-xs text-dim">{hint}</p>
      ) : null}
    </div>
  );

  const count = (
    id: string,
    labelText: string,
    v: string,
    set: (x: string) => void,
    max: number,
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{labelText}</Label>
      <Input
        id={id}
        inputMode="numeric"
        className="tabular"
        value={v}
        onChange={(e) => {
          set(e.target.value);
          setTouched(true);
        }}
      />
      {touched && badCount(v, max) && (
        <FieldError message={`A whole number between 0 and ${max}.`} />
      )}
    </div>
  );

  return (
    <Modal title={`Edit ${TIER_LABEL[plan.tier]}`} onClose={onClose} wide>
      <div className="space-y-5">
        <p className="rounded-lg border border-line bg-card-hover px-3.5 py-2.5 text-xs leading-relaxed text-dim">
          Changes apply to memberships sold from now on. Anyone who already
          holds this tier keeps exactly what they bought.
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          {money("tp-price", "Price", price, setPrice)}
          {count("tp-days", "Valid for (days)", days, setDays, 730)}
        </div>

        <fieldset className="space-y-4 rounded-lg border border-line p-4">
          <legend className="px-1 text-xs font-medium text-dim">
            What the tier includes
          </legend>
          <div className="grid gap-4 sm:grid-cols-3">
            {count("tp-cuts", "Free haircuts", haircuts, setHaircuts, 20)}
            {count("tp-std", "Standard picks", standardPicks, setStandardPicks, 20)}
            {count("tp-prem", "Premium picks", premiumPicks, setPremiumPicks, 20)}
          </div>
        </fieldset>

        <fieldset className="space-y-4 rounded-lg border border-line p-4">
          <legend className="px-1 text-xs font-medium text-dim">
            Allowances · what one redemption covers
          </legend>
          <p className="text-xs leading-relaxed text-dim">
            A member choosing something dearer pays the difference. This is the
            lever that keeps advanced cuts, colour and treatments worth selling:
            a {formatMoney(haircutAllowance || "0")} haircut allowance against a{" "}
            {formatMoney("999.00")} cut still leaves{" "}
            {formatMoney(
              String(Math.max(999 - Number(haircutAllowance || 0), 0)),
            )}{" "}
            to pay.
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            {money("tp-ha", "Haircut", haircutAllowance, setHaircutAllowance)}
            {money("tp-sa", "Standard pick", standardAllowance, setStandardAllowance)}
            {money("tp-pa", "Premium pick", premiumAllowance, setPremiumAllowance)}
          </div>
        </fieldset>

        <fieldset className="space-y-4 rounded-lg border border-line p-4">
          <legend className="px-1 text-xs font-medium text-dim">
            One-time bill benefit
          </legend>
          <div className="grid gap-4 sm:grid-cols-2">
            {money("tp-bd", "Amount off", billAmount, setBillAmount, "Set to 0 to remove it from this tier.")}
            {money("tp-bm", "Minimum bill", billMin, setBillMin, "Measured before benefits come off.")}
          </div>
        </fieldset>

        {/*
          * THE PERCENTAGE ALTERNATIVE.
          *
          * Last, and zero on every tier the product ships with, because it
          * REPLACES the model above rather than adding to it. A salon selling a
          * plain "so much percent off" card sets this; a salon on allowances
          * never touches it.
          */}
        <fieldset className="space-y-1.5 border-t border-line pt-4">
          <legend className="text-xs font-semibold uppercase tracking-wide text-dim">
            Or a flat discount instead
          </legend>
          <div className="flex items-center gap-2 pt-2">
            <Input
              id="tp-pct"
              className="tabular w-24"
              inputMode="decimal"
              value={percent}
              onChange={(e) => setPercent(e.target.value.trim())}
            />
            <Label htmlFor="tp-pct" className="text-sm text-dim">
              % off every service
            </Label>
          </div>
          <p className="text-xs text-dim">
            {Number(percent) > 0 ? (
              <>
                <span className="text-cream">
                  This tier gives {percent}% off instead of its one-time bill
                  benefit.
                </span>{" "}
                Allowances above still apply first and the percentage comes off
                what is left. Off-peak and seasonal do not stack on top. A
                percentage costs you most on your most expensive work and has no
                ceiling, which is why allowances are the default.
              </>
            ) : (
              "Leave at 0 to use the allowances above. Set a percentage only if you sell this tier as a flat discount card."
            )}
          </p>
        </fieldset>

        <ErrorNote error={error} />

        <div className="flex gap-2 pt-1">
          <Button type="button" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            className="flex-1"
            disabled={isPending || invalid}
            onClick={() => {
              setTouched(true);
              onSave({
                price,
                durationDays: Number(days),
                freeHaircuts: Number(haircuts),
                standardPicks: Number(standardPicks),
                premiumPicks: Number(premiumPicks),
                haircutAllowance,
                standardAllowance,
                premiumAllowance,
                billDiscountAmount: billAmount,
                billDiscountMinTotal: billMin,
                discountPercent: percent,
              });
            }}
          >
            {isPending ? "Saving…" : "Save tier"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return (
    <th className="py-2.5 pr-3 text-left text-xs font-medium tracking-wider text-gold/75 uppercase first:pl-4">
      {children}
    </th>
  );
}

/**
 * Names and prices a tier the salon is not currently selling.
 *
 * Deliberately only two fields. Everything else - duration, haircuts, picks,
 * allowances - takes the server's defaults and is set afterwards through Edit
 * tier, which already exists and lays those out properly. Duplicating that form
 * here would be a second place for the benefit model to drift.
 */
function OfferTierDialog({
  tier,
  onClose,
  onSave,
  isPending,
  error,
}: {
  tier: "silver" | "gold" | "royal";
  onClose: () => void;
  onSave: (input: { tier: "silver" | "gold" | "royal"; name: string; price: string }) => void;
  isPending: boolean;
  error: unknown;
}) {
  const [name, setName] = useState(TIER_LABEL[tier]);
  const [price, setPrice] = useState("");

  const priceIsValid = /^\d{1,8}(\.\d{1,2})?$/.test(price.trim());
  const canSave = name.trim().length > 0 && priceIsValid && !isPending;

  return (
    <Modal title={`Offer ${TIER_LABEL[tier]}`} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <Label htmlFor="tier-name">Name shown at the counter</Label>
          <Input
            id="tier-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div>
          <Label htmlFor="tier-price">Price</Label>
          <Input
            id="tier-price"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="349.00"
            inputMode="decimal"
          />
          {price.length > 0 && !priceIsValid && (
            <FieldError message="Enter a plain number, e.g. 349 or 349.00" />
          )}
        </div>

        <p className="text-xs leading-relaxed text-dim">
          It opens at 60 days with no benefits set. Use{" "}
          <span className="text-cream">Edit tier</span> afterwards to set the
          haircuts, picks and allowances. If this tier was withdrawn before, its
          existing members are still members and keep what they paid for.
        </p>

        <ErrorNote error={error} />

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!canSave}
            onClick={() => onSave({ tier, name: name.trim(), price: price.trim() })}
          >
            {isPending ? "Saving…" : `Offer ${TIER_LABEL[tier]}`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
