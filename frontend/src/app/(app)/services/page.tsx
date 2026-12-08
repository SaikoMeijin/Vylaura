"use client";

import { useMemo, useState } from "react";
import { Pencil, Plus, Search, Trash2, Upload } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format";
import { can, useMe } from "@/hooks/use-me";
import { useDebounced } from "@/hooks/use-debounced";
import {
  useAllCombos,
  useAllServices,
  useDeleteCombo,
  useDeleteService,
  useSaveCombo,
  useSaveService,
} from "@/hooks/use-catalog-admin";
import { PageHeader } from "@/components/shell/page-header";
import { MenuImportDialog } from "@/components/services/menu-import-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { ServiceDialog } from "@/components/services/service-dialog";
import { ComboDialog } from "@/components/services/combo-dialog";
import type { Combo, Service, ServiceGender } from "@/types/catalog";

type Tab = "services" | "combos";

const GENDER_LABEL: Record<ServiceGender, string> = {
  male: "Men",
  female: "Women",
  unisex: "Unisex",
};

export default function ServicesPage() {
  const { data: me } = useMe();
  const canManage = can(me, "service.manage");

  const [tab, setTab] = useState<Tab>("services");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounced(search, 300);

  const [editingService, setEditingService] = useState<Service | null>(null);
  const [editingCombo, setEditingCombo] = useState<Combo | null>(null);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);

  /* One search box serves both tabs, so both lists have to receive the term.
     Combos previously ignored it: the box relabelled itself "Search combos"
     and then did nothing, which reads as a broken control rather than an
     unimplemented one. */
  const services = useAllServices(debouncedSearch.trim() || undefined);
  const combos = useAllCombos(debouncedSearch.trim() || undefined);

  const saveService = useSaveService();
  const deleteService = useDeleteService();
  const saveCombo = useSaveCombo();
  const deleteCombo = useDeleteCombo();

  /* Grouped by category, in the server's sort order - the same order the
     billing screen uses, so the menu reads the same in both places. */
  const grouped = useMemo(() => {
    const map = new Map<string, Service[]>();
    for (const s of services.data ?? []) {
      const list = map.get(s.categoryName);
      if (list) list.push(s);
      else map.set(s.categoryName, [s]);
    }
    return [...map.entries()];
  }, [services.data]);

  /*
   * The server has ALREADY filtered these, by name and by price.
   *
   * This used to re-filter on the name in the browser, which quietly threw
   * away every combo the server had matched on its price - so searching 1800
   * returned the services priced at 1800 and none of the packages.
   */
  const comboRows = combos.data ?? [];

  const dialogOpen = creating || editingService || editingCombo;

  function closeDialogs() {
    setCreating(false);
    setEditingService(null);
    setEditingCombo(null);
    saveService.reset();
    saveCombo.reset();
  }

  return (
    <div className="px-5 py-6 md:px-8">
      <PageHeader
        title="Services"
        subtitle="The menu, and the combo packages built from it"
        action={
          canManage ? (
            <div className="flex flex-wrap gap-2">
              {/* Only offered on the services tab: a combo is built FROM the
                  menu, so importing one into the other makes no sense. */}
              {tab === "services" && (
                <Button variant="ghost" onClick={() => setImporting(true)}>
                  <Upload className="h-4 w-4" />
                  Import menu
                </Button>
              )}
              <Button variant="primary" onClick={() => setCreating(true)}>
                <Plus className="h-4 w-4" />
                {tab === "services" ? "Add service" : "Add combo"}
              </Button>
            </div>
          ) : undefined
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="flex gap-2">
          {(["services", "combos"] as Tab[]).map((t) => (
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
              {t}
            </button>
          ))}
        </div>

        <div className="relative min-w-[15rem] flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dim"
            aria-hidden="true"
          />
          <Input
            type="search"
            placeholder={`Search ${tab} or a price`}
            aria-label={`Search ${tab}`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
      </div>

      {tab === "services" ? (
        services.isLoading ? (
          <CardGridSkeleton />
        ) : services.error ? (
          <Card>
            <ErrorState
              error={services.error}
              onRetry={() => services.refetch()}
            />
          </Card>
        ) : grouped.length === 0 ? (
          <Card>
            <EmptyState
              title="No services match that search"
              hint="Clear the search to see the whole menu."
            />
          </Card>
        ) : (
          <div className="space-y-7">
            {grouped.map(([category, rows]) => (
              <section key={category}>
                <h2 className="mb-3 text-xs font-semibold tracking-wider text-muted uppercase">
                  {category}
                  <span className="ml-2 text-dim normal-case">
                    {rows.length}
                  </span>
                </h2>

                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {rows.map((s) => (
                    <Card
                      key={s.id}
                      className={cn(
                        "flex flex-col gap-2 p-4",
                        !s.isActive && "opacity-55",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 flex-1 text-sm font-medium text-cream">
                          {s.name}
                        </p>
                        {canManage && (
                          <RowActions
                            onEdit={() => setEditingService(s)}
                            onDelete={() => deleteService.mutate(s.id)}
                            busy={deleteService.isPending}
                            label={s.name}
                          />
                        )}
                      </div>

                      <p className="tabular text-lg font-semibold text-gold">
                        {s.isPriceVariable && (
                          <span className="mr-1 text-xs font-normal text-dim">
                            from
                          </span>
                        )}
                        {formatMoney(s.price)}
                      </p>

                      <div className="flex flex-wrap gap-1.5">
                        <Badge className="border-line bg-card-hover text-dim">
                          {GENDER_LABEL[s.gender]}
                        </Badge>
                        {s.isPriceVariable && (
                          <Badge className="border-muted/40 bg-gold-wash text-muted">
                            Variable price
                          </Badge>
                        )}
                        {/* What a membership can be spent on. Visible on the
                            card so an owner can audit the pools by scanning
                            the menu rather than opening 129 dialogs. */}
                        {s.isBasicHaircut && (
                          <Badge className="border-gold/40 bg-gold-wash text-gold">
                            Basic haircut
                          </Badge>
                        )}
                        {s.inStandardPool && (
                          <Badge className="border-[#9aa3ad]/45 bg-[#20242a] text-[#c8cdd4]">
                            Standard
                          </Badge>
                        )}
                        {s.inPremiumPool && (
                          <Badge className="border-[#a06cd5]/45 bg-[#241b30] text-[#c9a4f0]">
                            Premium
                          </Badge>
                        )}
                        {!s.isActive && (
                          <Badge className="border-line bg-card-hover text-dim">
                            Inactive
                          </Badge>
                        )}
                      </div>
                    </Card>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )
      ) : combos.isLoading ? (
        <CardGridSkeleton />
      ) : combos.error ? (
        <Card>
          <ErrorState error={combos.error} onRetry={() => combos.refetch()} />
        </Card>
      ) : comboRows.length === 0 ? (
        <Card>
          <EmptyState
            title="No combos yet"
            hint="A combo bundles two or more services at a single price."
            action={
              canManage ? (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    setTab("combos");
                    setCreating(true);
                  }}
                >
                  Add a combo
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {comboRows.map((c) => (
            <Card
              key={c.id}
              className={cn("p-4", !c.isActive && "opacity-55")}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 flex-1 text-sm font-medium text-cream">
                  {c.name}
                </p>
                {canManage && (
                  <RowActions
                    onEdit={() => setEditingCombo(c)}
                    onDelete={() => deleteCombo.mutate(c.id)}
                    busy={deleteCombo.isPending}
                    label={c.name}
                  />
                )}
              </div>

              <div className="mt-2 flex items-baseline gap-2">
                <span className="tabular text-lg font-semibold text-gold">
                  {formatMoney(c.comboPrice)}
                </span>
                <span className="tabular text-xs text-dim line-through">
                  {formatMoney(c.originalPrice)}
                </span>
              </div>
              <p className="tabular text-xs text-success">
                Saves {formatMoney(c.savings)}
              </p>

              <ul className="mt-3 space-y-1 border-t border-line-soft pt-3">
                {c.services.map((s) => (
                  <li
                    key={s.id}
                    className="flex justify-between gap-3 text-xs text-dim"
                  >
                    <span className="min-w-0 truncate">
                      {s.quantity > 1 && `${s.quantity} × `}
                      {s.name}
                    </span>
                    <span className="tabular shrink-0">
                      {formatMoney(s.price)}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="mt-3 flex flex-wrap gap-1.5">
                <Badge className="border-line bg-card-hover text-dim">
                  {GENDER_LABEL[c.gender]}
                </Badge>
                {!c.isActive && (
                  <Badge className="border-line bg-card-hover text-dim">
                    Inactive
                  </Badge>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {importing && <MenuImportDialog onClose={() => setImporting(false)} />}

      {dialogOpen && tab === "services" && (
        <ServiceDialog
          service={editingService ?? undefined}
          isPending={saveService.isPending}
          error={saveService.error}
          onClose={closeDialogs}
          onSave={(input) =>
            saveService.mutate(
              { id: editingService?.id, input },
              { onSuccess: closeDialogs },
            )
          }
        />
      )}

      {dialogOpen && tab === "combos" && (
        <ComboDialog
          combo={editingCombo ?? undefined}
          isPending={saveCombo.isPending}
          error={saveCombo.error}
          onClose={closeDialogs}
          onSave={(input) =>
            saveCombo.mutate(
              { id: editingCombo?.id, input },
              { onSuccess: closeDialogs },
            )
          }
        />
      )}
    </div>
  );
}

function RowActions({
  onEdit,
  onDelete,
  busy,
  label,
}: {
  onEdit: () => void;
  onDelete: () => void;
  busy: boolean;
  label: string;
}) {
  return (
    <div className="flex shrink-0 gap-0.5">
      <button
        type="button"
        aria-label={`Edit ${label}`}
        onClick={onEdit}
        className="rounded p-1.5 text-dim hover:bg-card-hover hover:text-gold"
      >
        <Pencil className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        aria-label={`Remove ${label}`}
        disabled={busy}
        /* Soft delete on the server - old invoices keep showing this item.
           A plain confirm is enough for something that is reversible. */
        onClick={() => {
          if (window.confirm(`Remove "${label}" from the menu?`)) onDelete();
        }}
        className="rounded p-1.5 text-dim hover:bg-error-wash hover:text-error"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function CardGridSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-32 w-full" />
      ))}
    </div>
  );
}
