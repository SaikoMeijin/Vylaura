"use client";

import { memo, useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format";
import {
  useCombos,
  useSellableProducts,
  useServices,
} from "@/hooks/use-catalog";
import { useMembershipPlans } from "@/hooks/use-memberships";
import { Card } from "@/components/ui/card";
import { Input, Segmented } from "@/components/ui/field";
import { SkeletonRows } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { matchesNameOrPrice } from "@/lib/catalog-search";
import type { Combo, Service } from "@/types/catalog";
import type { Gender } from "@/types/customer";
import type { SellableProduct } from "@/types/inventory";
import { TIER_LABEL, type MembershipPlan } from "@/types/membership";

type Tab = "services" | "combos" | "products" | "memberships";

export function CatalogPanel({
  customerGender,
  manualGender,
  onGenderChange,
  onAddService,
  onAddCombo,
  onAddProduct,
  onAddMembership,
  membershipBlocked,
  membershipBlockedReason,
}: {
  /** From the chosen customer. null for an anonymous walk-in. */
  customerGender: Gender | null;
  /** What the receptionist picked by hand when there is no customer. */
  manualGender: Gender | null;
  onGenderChange: (gender: Gender | null) => void;
  onAddService: (service: Service) => void;
  onAddCombo: (combo: Combo) => void;
  onAddProduct: (product: SellableProduct) => void;
  onAddMembership: (plan: MembershipPlan) => void;
  /** True once a plan is on the bill, or the customer already holds one. */
  membershipBlocked: boolean;
  membershipBlockedReason?: string;
}) {
  /*
   * A customer's own gender always wins. The manual filter exists only for an
   * anonymous walk-in, and it stays on screen once used - an earlier version
   * hid it as soon as a gender was chosen, which left no way back to Women
   * after picking Men.
   */
  const gender = customerGender ?? manualGender;
  const showGenderFilter = customerGender === null;
  const [tab, setTab] = useState<Tab>("services");
  const [search, setSearch] = useState("");

  const services = useServices(gender);
  const combos = useCombos(gender);
  const products = useSellableProducts();
  const plans = useMembershipPlans();

  /*
   * Lower-cased once, and matched against NAME OR PRICE on every tab.
   *
   * This screen filters the catalogue it already holds rather than asking the
   * server per keystroke, so the price matching the repositories do for the
   * management screens never reached it. A receptionist often knows the number
   * before the name - "the one-sixty-nine cut" - and typing 169 returned
   * nothing at all.
   */
  const term = search.trim().toLowerCase();

  /**
   * Grouped by category, in the server's categorySortOrder. The list arrives
   * already sorted, so this only has to preserve first-seen order rather than
   * re-sort and risk disagreeing with the menu on the wall.
   */
  const grouped = useMemo(() => {
    const rows = (services.data ?? []).filter((s) =>
      matchesNameOrPrice(s.name, s.price, term),
    );
    const map = new Map<string, Service[]>();
    for (const s of rows) {
      const list = map.get(s.categoryName);
      if (list) list.push(s);
      else map.set(s.categoryName, [s]);
    }
    return [...map.entries()];
  }, [services.data, term]);

  const comboRows = (combos.data ?? []).filter((c) =>
    matchesNameOrPrice(c.name, c.comboPrice, term),
  );
  const productRows = (products.data ?? []).filter((p) =>
    matchesNameOrPrice(p.name, p.sellingPrice, term),
  );
  const planRows = (plans.data ?? []).filter((p) =>
    matchesNameOrPrice(p.name, p.price, term),
  );

  /* Products is always offered. A receptionist sells them too, so hiding the
     tab would misrepresent the product rather than the permission. */
  /*
   * Memberships sit alongside services and products because that is what they
   * are at the counter - something added to a bill. The old flow hid the sale
   * behind a button that only appeared once a customer had been looked up,
   * and the fee never reached an invoice at all.
   */
  const tabs: { id: Tab; label: string }[] = [
    { id: "services", label: "Services" },
    { id: "combos", label: "Combos" },
    { id: "products", label: "Products" },
    { id: "memberships", label: "Memberships" },
  ];


  return (
    <Card className="flex min-h-0 flex-col">
      <div className="space-y-3 border-b border-line-soft p-4">
        <div className="flex flex-wrap items-center gap-2">
          {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                aria-pressed={tab === t.id}
                className={cn(
                  "rounded-lg px-3.5 py-2 text-sm font-medium transition-colors",
                  tab === t.id
                    ? "bg-gold-wash text-gold"
                    : "text-dim hover:bg-card-hover hover:text-cream",
                )}
            >
              {t.label}
            </button>
          ))}

          {/* With no customer there is no gender to filter on, so the whole
              menu would load. Let the receptionist narrow it by hand - and
              keep the control visible so they can change their mind. */}
          {showGenderFilter && (tab === "services" || tab === "combos") && (
            <div className="ml-auto">
              <Segmented
                name="Menu"
                value={manualGender ?? "all"}
                onChange={(v) =>
                  onGenderChange(v === "all" ? null : (v as Gender))
                }
                options={[
                  { value: "all", label: "All" },
                  { value: "male", label: "Men" },
                  { value: "female", label: "Women" },
                ]}
              />
            </div>
          )}
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dim"
            aria-hidden="true"
          />
          <Input
            type="search"
            /* Names AND prices. Typing 169 finds the 169 cut, and it rounds -
               nobody at a counter types the paise. */
            placeholder={`Search ${tab} or a price`}
            aria-label={`Search ${tab}`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
      </div>

      <div className="max-h-[26rem] min-h-0 flex-1 overflow-y-auto">
        {tab === "services" && (
          <QueryBody
            isLoading={services.isLoading}
            error={services.error}
            onRetry={services.refetch}
            isEmpty={grouped.length === 0}
            emptyTitle="No services match that search"
          >
            {grouped.map(([category, rows]) => (
              <div key={category}>
                <p className="sticky top-0 z-10 bg-card px-4 py-2 text-xs font-semibold tracking-wider text-muted uppercase">
                  {category}
                </p>
                <ul>
                  {rows.map((s) => (
                    <PickRow
                      key={s.id}
                      title={s.name}
                      price={
                        s.isPriceVariable
                          ? `from ${formatMoney(s.price)}`
                          : formatMoney(s.price)
                      }
                      payload={s}
                      onAdd={onAddService}
                    />
                  ))}
                </ul>
              </div>
            ))}
          </QueryBody>
        )}

        {tab === "combos" && (
          <QueryBody
            isLoading={combos.isLoading}
            error={combos.error}
            onRetry={combos.refetch}
            isEmpty={comboRows.length === 0}
            emptyTitle="No combos available"
          >
            <ul>
              {comboRows.map((c) => (
                <PickRow
                  key={c.id}
                  title={c.name}
                  meta={`${c.services.length} services · saves ${formatMoney(c.savings)}`}
                  price={formatMoney(c.comboPrice)}
                  payload={c}
                  onAdd={onAddCombo}
                />
              ))}
            </ul>
          </QueryBody>
        )}

        {tab === "memberships" && (
          <QueryBody
            isLoading={plans.isLoading}
            error={plans.error}
            onRetry={plans.refetch}
            isEmpty={planRows.length === 0}
            emptyTitle="No membership tiers on sale"
          >
            {membershipBlocked && membershipBlockedReason && (
              <p className="border-b border-line-soft bg-warning-wash px-4 py-2.5 text-xs text-warning">
                {membershipBlockedReason}
              </p>
            )}
            <ul>
              {planRows.map((p) => (
                <PickRow
                  key={p.id}
                  /* No MOST POPULAR here - this screen is the till, not a
                     shopfront, and the person using it already knows. */
                  title={TIER_LABEL[p.tier]}
                  meta={[
                    `${p.freeHaircuts} free basic haircut${p.freeHaircuts === 1 ? "" : "s"}`,
                    p.premiumPicks > 0
                      ? `pick any ${p.premiumPicks} premium`
                      : `pick any ${p.standardPicks}`,
                    Number(p.billDiscountAmount) > 0
                      ? `${formatMoney(p.billDiscountAmount)} off a ${formatMoney(p.billDiscountMinTotal)}+ bill`
                      : null,
                    `${p.durationDays} days`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  price={formatMoney(p.price)}
                  disabled={membershipBlocked}
                  payload={p}
                  onAdd={onAddMembership}
                />
              ))}
            </ul>
          </QueryBody>
        )}

        {tab === "products" && (
          <QueryBody
            isLoading={products.isLoading}
            error={products.error}
            onRetry={products.refetch}
            isEmpty={productRows.length === 0}
            emptyTitle="No products in stock"
          >
            <ul>
              {productRows.map((p) => (
                <PickRow
                  key={p.id}
                  title={p.name}
                  meta={[
                    p.brand,
                    p.currentStock > 0
                      ? `${p.currentStock} in stock`
                      : "Out of stock",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  price={formatMoney(p.sellingPrice)}
                  disabled={p.currentStock <= 0}
                  payload={p}
                  onAdd={onAddProduct}
                />
              ))}
            </ul>
          </QueryBody>
        )}
      </div>
    </Card>
  );
}

function QueryBody({
  isLoading,
  error,
  onRetry,
  isEmpty,
  emptyTitle,
  children,
}: {
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  isEmpty: boolean;
  emptyTitle: string;
  children: React.ReactNode;
}) {
  if (isLoading) return <SkeletonRows rows={6} />;
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (isEmpty) return <EmptyState title={emptyTitle} />;
  return <>{children}</>;
}

type PickRowProps<T> = {
  payload: T;
  title: string;
  meta?: string;
  price: string;
  disabled?: boolean;
  onAdd: (payload: T) => void;
};

/**
 * One tappable row. Sized for a finger on a counter tablet, not a mouse.
 *
 * Memoised on purpose: the menu is ~131 of these, and without this every
 * basket edit and every quote response re-rendered all of them, which is what
 * made a tap feel like it lagged behind the finger.
 *
 * That is also why it takes `payload` plus a stable handler rather than an
 * inline `onAdd={() => add(item)}` - a fresh closure on every render would
 * change the props each time and defeat the memo entirely.
 */
function PickRowInner<T>({
  payload,
  title,
  meta,
  price,
  disabled,
  onAdd,
}: PickRowProps<T>) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onAdd(payload)}
        disabled={disabled}
        className="flex w-full items-center gap-3 border-b border-line-soft px-4 py-3 text-left transition-colors hover:bg-card-hover disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Plus className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-cream">{title}</span>
          {meta && <span className="block text-xs text-dim">{meta}</span>}
        </span>
        <span className="tabular shrink-0 text-sm text-muted">{price}</span>
      </button>
    </li>
  );
}

/* memo() erases the generic, so the cast restores it for call sites. */
const PickRow = memo(PickRowInner) as typeof PickRowInner;
