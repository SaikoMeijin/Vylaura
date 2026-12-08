"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, Loader2, Search, UserX } from "lucide-react";
import { api } from "@/lib/api/client";
import { isApiError, isNotFound } from "@/lib/api/errors";
import { capPhoneInput, formatDate, formatPhone } from "@/lib/format";
import { useDebounced } from "@/hooks/use-debounced";
import { useMarketingConsent } from "@/hooks/use-marketing-consent";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Label, Segmented } from "@/components/ui/field";
import { GenderIcon } from "@/components/ui/gender-icon";
import { ErrorNote } from "@/components/ui/states";
import { Badge } from "@/components/ui/badge";
import { TIER_LABEL, TIER_STYLE } from "@/types/membership";
import type { Customer, CustomerLookup, Gender } from "@/types/customer";

export type Selection =
  | { kind: "customer"; customer: CustomerLookup }
  | { kind: "anonymous" };

/**
 * The ten local digits of an Indian mobile, or the raw digits if the input is
 * not one of the recognised prefixed forms. Mirrors normalizePhone on the
 * server, which accepts "+91 98765 43210", "098765 43210" and "9876543210" as
 * the same customer.
 */
function localDigits(raw: string): string {
  const d = raw.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) return d.slice(2);
  if (d.length === 13 && d.startsWith("091")) return d.slice(3);
  if (d.length === 11 && d.startsWith("0")) return d.slice(1);
  return d;
}

/**
 * An Indian mobile is ten digits STARTING 6, 7, 8 or 9. Anything else has
 * nothing to look up.
 *
 * The leading digit used to be ignored here and checked only on the server, so
 * a number like 5479530759 fired a lookup that came back 400, and the billing
 * screen then showed the same validation message twice - once from the failed
 * lookup and once from the failed add - with no hint that the first digit was
 * the problem. Matching the server's rule here means the request is never
 * made and the field says what is actually wrong.
 */
const isSearchable = (phone: string) => /^[6-9][0-9]{9}$/.test(localDigits(phone));

/** Ten digits entered, but not a mobile number. Worth saying out loud. */
const isImpossibleNumber = (phone: string) => {
  const d = localDigits(phone);
  return d.length >= 10 && !/^[6-9][0-9]{9}$/.test(d);
};

export function CustomerPanel({
  selection,
  onSelect,
  onClear,
}: {
  selection: Selection | null;
  onSelect: (selection: Selection) => void;
  onClear: () => void;
}) {
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [gender, setGender] = useState<Gender | null>(null);

  /*
   * A match that has been FOUND but not yet confirmed.
   *
   * Never selected automatically. Phone numbers get mistyped, and silently
   * adopting whoever owns the number typed by accident bills one customer's
   * visit, membership benefits and WhatsApp receipt to another - a mistake the
   * receptionist has no way of seeing until it is on somebody's bill.
   */
  const [found, setFound] = useState<CustomerLookup | null>(null);

  /*
   * Numbers the receptionist has already said are NOT their customer.
   *
   * Without this, saying "not them" and leaving the number alone re-opens the
   * same prompt on the next keystroke, which is unusable.
   */
  const [rejected, setRejected] = useState<string | null>(null);

  const debouncedPhone = useDebounced(phone, 400);

  /*
   * A 404 here is the HAPPY PATH - it means a new walk-in, and the name and
   * gender already on screen are what gets saved. It is deliberately a
   * mutation rather than a query so a "not found" never lands in the query
   * cache as an error.
   */
  const lookup = useMutation({
    mutationFn: (raw: string) =>
      api.get<CustomerLookup>("/customers/lookup", { phone: raw }),
    onSuccess: (customer) => {
      setFound(customer);
      // Fill the rest of the form from their record, so the whole thing reads
      // as one filled-in form rather than a search box with a hidden answer.
      // Confirming is what makes it count; "Not them" puts it back.
      setName(customer.name);
      setGender(customer.gender);
    },
    onError: () => setFound(null),
  });

  const consent = useMarketingConsent();

  const quickAdd = useMutation({
    mutationFn: (input: { name: string; phone: string; gender: Gender }) =>
      api.post<Customer>("/customers", input),
    onSuccess: (customer) =>
      onSelect({
        kind: "customer",
        customer: { ...customer, membership: null },
      }),
  });

  /*
   * Looks the number up as soon as there is a whole one, without a button.
   *
   * The receptionist is typing a number they were just told, with a customer
   * standing there; making them stop and press Search before the name field
   * even appears was the thing this panel got wrong. The ref is what stops a
   * re-render or a returning-to-the-same-number from firing a second request.
   */
  const lastLookedUp = useRef<string | null>(null);

  useEffect(() => {
    const trimmed = debouncedPhone.trim();

    if (!isSearchable(trimmed)) {
      lastLookedUp.current = null;
      setFound(null);
      return;
    }
    if (trimmed === lastLookedUp.current) return;

    lastLookedUp.current = trimmed;
    quickAdd.reset();
    // Do not pre-validate the format. The server normalises "+91 98765 43210",
    // "098765 43210" and "9876543210" to the same customer.
    lookup.mutate(trimmed);
    // `lookup` and `quickAdd` are stable mutation objects; including them would
    // re-run this on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedPhone]);

  function searchNow(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = phone.trim();
    if (!isSearchable(trimmed)) return;
    setRejected(null);
    lastLookedUp.current = trimmed;
    quickAdd.reset();
    lookup.mutate(trimmed);
  }

  /* A 409 on quick-add returns whoever already owns that number, so the
     receptionist can switch to them instead of dead-ending on the error. */
  const clash =
    isApiError(quickAdd.error) && quickAdd.error.code === "CONFLICT"
      ? ((quickAdd.error.details as { customer?: Customer } | undefined)
          ?.customer ?? null)
      : null;

  if (selection?.kind === "anonymous") {
    return (
      <Card className="flex items-center justify-between gap-4 px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-full border border-line text-dim">
            <UserX className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-medium text-cream">Walk-in</p>
            <p className="text-xs text-dim">
              No customer record. No WhatsApp bill will be sent.
            </p>
          </div>
        </div>
        <Button size="sm" variant="ghost" onClick={onClear}>
          Change
        </Button>
      </Card>
    );
  }

  if (selection?.kind === "customer") {
    const c = selection.customer;
    const m = c.membership;

    return (
      <Card className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <GenderIcon gender={c.gender} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-sm font-medium text-cream">
                {c.name}
              </p>
              {/*
                * The TIER, and nothing else.
                *
                * A New/Regular badge here tells the receptionist nothing they
                * can act on mid-bill, whereas the tier decides which benefits
                * they can offer. Standing belongs on the Customers page.
                */}
              {m && (
                <Badge className={TIER_STYLE[m.tier]}>{TIER_LABEL[m.tier]}</Badge>
              )}
            </div>
            <p className="tabular text-xs text-dim">
              {formatPhone(c.phone)} · {c.totalVisits} visit
              {c.totalVisits === 1 ? "" : "s"}
            </p>

            {/*
              * What is actually left, spelled out.
              *
              * A receptionist cannot offer a benefit they cannot see, and
              * "Gold member" on its own does not say whether the free haircut
              * has already gone.
              */}
            {m && (
              <p className="mt-1 text-xs text-gold">
                {[
                  m.haircutsRemaining > 0
                    ? `${m.haircutsRemaining} free haircut${m.haircutsRemaining === 1 ? "" : "s"}`
                    : null,
                  m.standardPicksRemaining > 0
                    ? `${m.standardPicksRemaining} standard pick${m.standardPicksRemaining === 1 ? "" : "s"}`
                    : null,
                  m.premiumPicksRemaining > 0
                    ? `${m.premiumPicksRemaining} premium pick${m.premiumPicksRemaining === 1 ? "" : "s"}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ") || "No benefits left this term"}
                {` · ends ${formatDate(m.endDate)}`}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <ConsentControl
            customer={c}
            pending={consent.isPending}
            onSet={(status) => {
              consent.mutate(
                { id: c.id, status },
                {
                  // Keep the card in step without a refetch; the receptionist
                  // is mid-bill and should see the answer immediately.
                  onSuccess: () =>
                    onSelect({
                      kind: "customer",
                      customer: { ...c, marketingStatus: status },
                    }),
                },
              );
            }}
          />
          <Button size="sm" variant="ghost" onClick={onClear}>
            Change
          </Button>
        </div>
      </Card>
    );
  }

  const searchable = isSearchable(phone);
  const showConfirm = found !== null && rejected !== phone.trim();
  /* An existing customer is joined, not created - so nothing is saved and the
     bill simply starts. A new one has to be added first. */
  const isNew = !showConfirm && searchable && !lookup.isPending;

  return (
    <Card className="p-5">
      <form onSubmit={searchNow} className="space-y-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-[0.95rem] font-semibold text-cream">Customer</h2>
          {/* Some customers will not give a number. Offering this explicitly is
              what stops a receptionist inventing a fake one. */}
          <button
            type="button"
            onClick={() => onSelect({ kind: "anonymous" })}
            className="text-sm text-dim underline-offset-4 hover:text-gold hover:underline"
          >
            Skip, bill as a walk-in
          </button>
        </div>

        {/*
          * PHONE, NAME AND GENDER TOGETHER, all at once.
          *
          * The name field used to appear only after a search came back empty,
          * so the receptionist could not fill the form in the order the
          * customer says it. Everything is on screen from the start; the
          * number is what decides whether this saves a new record or joins an
          * existing one.
          */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="cust-phone">Phone number</Label>
            <div className="relative">
              <Input
                id="cust-phone"
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="off"
                autoFocus
                placeholder="98765 43210"
                value={phone}
                onChange={(e) => {
                  setPhone(capPhoneInput(e.target.value));
                  setRejected(null);
                }}
                className="tabular pr-9"
              />
              <span className="absolute top-1/2 right-3 -translate-y-1/2 text-dim">
                {lookup.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
            </div>
            <p className="text-[0.7rem] text-dim">
              {lookup.isPending
                ? "Checking…"
                : "We check for an existing customer as you type."}
            </p>
            {/* Names the rule that was actually broken. "Enter a valid
                10-digit mobile number" is baffling in front of ten digits. */}
            {isImpossibleNumber(phone) && (
              <p className="text-[0.7rem] text-warning">
                Indian mobile numbers start with 6, 7, 8 or 9.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cust-name">Name</Label>
            <Input
              id="cust-name"
              placeholder="Customer name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Gender</Label>
            <Segmented
              name="Gender"
              value={gender}
              onChange={setGender}
              options={[
                { value: "male", label: "Male" },
                { value: "female", label: "Female" },
              ]}
            />
            <p className="text-[0.7rem] text-dim">
              Filters the menu to the services they can be sold.
            </p>
          </div>
        </div>

        {/*
          * The confirmation. A match is shown, never adopted.
          *
          * Everything a receptionist needs to say "yes, that's them" out loud
          * is here - the name, how many times they have been in, and the
          * membership tier that decides what can be offered on this bill.
          */}
        {showConfirm && found && (
          <div className="rounded-lg border border-gold/35 bg-gold-wash p-4">
            <p className="text-xs tracking-wider text-gold/75 uppercase">
              Already a customer
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <GenderIcon gender={found.gender} />
              <span className="text-sm font-medium text-cream">
                {found.name}
              </span>
              {found.membership && (
                <Badge className={TIER_STYLE[found.membership.tier]}>
                  {TIER_LABEL[found.membership.tier]}
                </Badge>
              )}
            </div>
            <p className="tabular mt-1 text-xs text-dim">
              {formatPhone(found.phone)} · {found.totalVisits} visit
              {found.totalVisits === 1 ? "" : "s"}
              {found.lastVisitAt
                ? ` · last on ${formatDate(found.lastVisitAt)}`
                : ""}
            </p>

            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="primary"
                onClick={() => onSelect({ kind: "customer", customer: found })}
              >
                <Check className="h-4 w-4" />
                Yes, start their bill
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  // Their record stays untouched; the form goes back to blank
                  // so the number can be re-checked without a stale name
                  // sitting under it.
                  setRejected(phone.trim());
                  setFound(null);
                  setName("");
                  setGender(null);
                }}
              >
                Not them
              </Button>
            </div>
          </div>
        )}

        {lookup.isError && !isNotFound(lookup.error) && (
          <ErrorNote error={lookup.error} />
        )}

        {clash ? (
          <div className="space-y-2">
            <ErrorNote error={quickAdd.error} />
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() =>
                onSelect({
                  kind: "customer",
                  customer: { ...clash, membership: null },
                })
              }
            >
              Use {clash.name} instead
            </Button>
          </div>
        ) : (
          <ErrorNote error={quickAdd.error} />
        )}

        {/* Only offered once the number is whole and known to be new. Adding on
            a half-typed number is how duplicate records get made. */}
        {isNew && (
          <div className="space-y-2">
            <p className="text-xs text-dim">
              New customer. They will be added when the bill starts.
            </p>
            <Button
              type="button"
              variant="primary"
              className="w-full"
              disabled={!name.trim() || !gender || quickAdd.isPending}
              onClick={() =>
                gender &&
                quickAdd.mutate({
                  name: name.trim(),
                  phone: phone.trim(),
                  gender,
                })
              }
            >
              {quickAdd.isPending ? "Adding…" : "Add & start billing"}
            </Button>
          </div>
        )}

        {!searchable && (
          <p className="text-xs text-dim">
            Enter the full ten-digit number, or skip and bill as a walk-in.
          </p>
        )}
      </form>
    </Card>
  );
}

/**
 * Asking for WhatsApp consent, at the only moment it can honestly be asked.
 *
 * Deliberately small and quiet. It is not a step in the billing flow and must
 * not become one - a receptionist under pressure will click whatever unblocks
 * the bill, and a tick obtained that way is not consent, it is a liability
 * dressed as one.
 *
 * "unknown" is the default state and means NO marketing is sent. That is the
 * correct default rather than a gap: Meta requires evidence of an affirmative
 * opt-in before a business messages anyone.
 */
function ConsentControl({
  customer,
  pending,
  onSet,
}: {
  customer: Customer;
  pending: boolean;
  onSet: (status: "opted_in" | "opted_out") => void;
}) {
  if (customer.marketingStatus === "opted_out") {
    return (
      <span
        className="text-xs text-dim"
        title="This customer asked not to receive offers. Campaigns skip them."
      >
        No offers
      </span>
    );
  }

  if (customer.marketingStatus === "opted_in") {
    return (
      <button
        type="button"
        disabled={pending}
        onClick={() => onSet("opted_out")}
        className="text-xs text-gold underline-offset-4 hover:underline disabled:opacity-50"
        title="They agreed to receive offers on WhatsApp. Click if they have asked you to stop."
      >
        Offers on
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => onSet("opted_in")}
      className="text-xs text-dim underline-offset-4 hover:text-gold hover:underline disabled:opacity-50"
      title="Ask before ticking. Offers are only sent to customers who have said yes."
    >
      {pending ? "Saving…" : "Ask about offers"}
    </button>
  );
}
