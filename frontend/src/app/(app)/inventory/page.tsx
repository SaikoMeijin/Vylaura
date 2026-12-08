"use client";

import { useState } from "react";
import { AlertTriangle, PackagePlus, Pencil, Plus, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format";
import { useBranchScope } from "@/lib/branch-scope";
import { useDebounced } from "@/hooks/use-debounced";
import {
  useDeleteProduct,
  useInventoryProducts,
  useInventorySummary,
  useRecordPurchase,
  useSaveProduct,
  useSetMinStock,
} from "@/hooks/use-inventory";
import { PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { SkeletonRows } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import {
  RecordCard,
  RecordCardActions,
  RecordCardHeader,
  RecordCardList,
  RecordFields,
} from "@/components/ui/record-card";
import { ProductDialog } from "@/components/inventory/product-dialog";
import { PurchaseDialog } from "@/components/inventory/purchase-dialog";
import type { Product } from "@/types/inventory";

export default function InventoryPage() {
  const { isSuperOwner, branchId } = useBranchScope();

  const [search, setSearch] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [creating, setCreating] = useState(false);
  const [purchasing, setPurchasing] = useState<Product | null>(null);

  const debouncedSearch = useDebounced(search, 300);
  const products = useInventoryProducts({
    search: debouncedSearch.trim() || undefined,
    lowStockOnly: lowOnly,
  });
  const summary = useInventorySummary();

  const saveProduct = useSaveProduct();
  const deleteProduct = useDeleteProduct();
  const purchase = useRecordPurchase();
  const minStock = useSetMinStock();

  const rows = products.data ?? [];

  if (isSuperOwner && !branchId) {
    return (
      <div className="px-5 py-6 md:px-8">
        <PageHeader title="Inventory" />
        <Card>
          <EmptyState
            title="Choose a working branch"
            hint="Stock is tracked per branch, so this page needs one selected in the sidebar."
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="px-5 py-6 md:px-8">
      <PageHeader
        title="Inventory"
        subtitle="Retail stock at this branch"
        action={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            Add product
          </Button>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-2">
        <KpiCard
          label="Low stock"
          value={String(summary.data?.lowStockCount ?? 0)}
          hint="At or below the minimum level"
        />
        <KpiCard
          label="Stock value"
          value={formatMoney(summary.data?.stockValueAtCost ?? "0.00")}
          hint="At cost price"
          accent
        />
      </div>

      <Card className="mb-5 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[15rem] flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dim"
              aria-hidden="true"
            />
            <Input
              type="search"
              placeholder="Search products or a price"
              aria-label="Search products"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>

          <button
            type="button"
            aria-pressed={lowOnly}
            onClick={() => setLowOnly((v) => !v)}
            className={cn(
              "flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-sm transition-colors",
              lowOnly
                ? "border-warning/50 bg-warning-wash text-warning"
                : "border-line text-dim hover:text-cream",
            )}
          >
            <AlertTriangle className="h-4 w-4" />
            Low stock only
          </button>
        </div>

        {/* The filter joins through inventory_item, so a product never
            purchased at this branch has no row and drops out entirely. */}
        {lowOnly && (
          <p className="mt-2.5 text-xs text-dim">
            Products never stocked at this branch are not counted here. They
            have no stock record yet.
          </p>
        )}
      </Card>

      <Card className="overflow-hidden">
        {products.isLoading ? (
          <SkeletonRows rows={8} />
        ) : products.error ? (
          <ErrorState
            error={products.error}
            onRetry={() => products.refetch()}
          />
        ) : rows.length === 0 ? (
          <EmptyState
            title={
              debouncedSearch || lowOnly
                ? "No products match"
                : "No products yet"
            }
            hint="Add the retail products you sell at the counter."
            action={
              <Button
                size="sm"
                variant="primary"
                onClick={() => setCreating(true)}
              >
                Add a product
              </Button>
            }
          />
        ) : (
          <>
          {/*
            * PHONE: one card per product.
            *
            * Stock level leads, because the reason anyone opens this screen on
            * a phone is to check whether something has run out while standing
            * in front of the shelf.
            */}
          <div className="p-3 md:hidden">
            <RecordCardList>
              {rows.map((p) => (
                <RecordCard
                  key={p.id}
                  className={p.isActive ? undefined : "opacity-55"}
                >
                  <RecordCardHeader
                    title={p.name}
                    subtitle={
                      [p.brand, p.category].filter(Boolean).join(" · ") || "-"
                    }
                    trailing={
                      <div className="tabular text-base font-semibold text-cream">
                        {formatMoney(p.sellingPrice)}
                      </div>
                    }
                  />

                  <div className="mt-3">
                    <StockBar
                      current={p.currentStock}
                      min={p.minStockLevel}
                      isLow={p.isLow}
                    />
                  </div>

                  <RecordFields
                    columns={2}
                    items={[
                      { label: "Cost", value: formatMoney(p.costPrice) },
                      {
                        label: "Minimum",
                        value: (
                          <button
                            type="button"
                            onClick={() => {
                              const next = window.prompt(
                                `Minimum stock level for ${p.name}`,
                                String(p.minStockLevel),
                              );
                              if (next === null) return;
                              const value = Number(next);
                              if (Number.isInteger(value) && value >= 0) {
                                minStock.mutate({
                                  productId: p.id,
                                  minStockLevel: value,
                                });
                              }
                            }}
                            className="tabular text-left text-sm text-cream underline decoration-dim underline-offset-4"
                          >
                            {p.minStockLevel}
                          </button>
                        ),
                      },
                    ]}
                  />

                  <RecordCardActions>
                    <Button size="sm" onClick={() => setPurchasing(p)}>
                      <PackagePlus className="h-4 w-4" />
                      Add stock
                    </Button>
                    <Button size="sm" onClick={() => setEditing(p)}>
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                  </RecordCardActions>
                </RecordCard>
              ))}
            </RecordCardList>
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[50rem] text-sm">
              <thead>
                <tr className="border-b border-line text-left">
                  <Th>Product</Th>
                  <Th>Stock</Th>
                  <Th align="right">Cost</Th>
                  <Th align="right">Selling</Th>
                  <th className="w-24" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {rows.map((p) => (
                  <tr
                    key={p.id}
                    className={p.isActive ? "hover:bg-card-hover" : "opacity-55"}
                  >
                    <td className="py-3 pr-3 pl-4">
                      <span className="block font-medium text-cream">
                        {p.name}
                      </span>
                      <span className="block text-xs text-dim">
                        {[p.brand, p.category].filter(Boolean).join(" · ") ||
                          "-"}
                      </span>
                    </td>

                    <td className="py-3 pr-3">
                      <StockBar
                        current={p.currentStock}
                        min={p.minStockLevel}
                        isLow={p.isLow}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = window.prompt(
                            `Minimum stock level for ${p.name}`,
                            String(p.minStockLevel),
                          );
                          if (next === null) return;
                          const value = Number(next);
                          if (Number.isInteger(value) && value >= 0) {
                            minStock.mutate({
                              productId: p.id,
                              minStockLevel: value,
                            });
                          }
                        }}
                        className="tabular mt-1 text-[0.7rem] text-dim underline-offset-4 hover:text-gold hover:underline"
                      >
                        min {p.minStockLevel}
                      </button>
                    </td>

                    <td className="tabular py-3 pr-3 text-right text-dim">
                      {formatMoney(p.costPrice)}
                    </td>
                    <td className="tabular py-3 pr-3 text-right font-medium text-cream">
                      {formatMoney(p.sellingPrice)}
                    </td>

                    <td className="py-3 pr-4">
                      <div className="flex justify-end gap-0.5">
                        <button
                          type="button"
                          aria-label={`Add stock for ${p.name}`}
                          onClick={() => setPurchasing(p)}
                          className="rounded p-1.5 text-dim hover:bg-card-hover hover:text-success"
                        >
                          <PackagePlus className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Edit ${p.name}`}
                          onClick={() => setEditing(p)}
                          className="rounded p-1.5 text-dim hover:bg-card-hover hover:text-gold"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Card>

      {(creating || editing) && (
        <ProductDialog
          product={editing ?? undefined}
          isPending={saveProduct.isPending}
          error={saveProduct.error}
          onClose={() => {
            setCreating(false);
            setEditing(null);
            saveProduct.reset();
          }}
          onSave={(input) =>
            saveProduct.mutate(
              { id: editing?.id, input },
              {
                onSuccess: () => {
                  setCreating(false);
                  setEditing(null);
                },
              },
            )
          }
        />
      )}

      {purchasing && (
        <PurchaseDialog
          product={purchasing}
          isPending={purchase.isPending}
          error={purchase.error}
          onClose={() => {
            setPurchasing(null);
            purchase.reset();
          }}
          onSave={(input) =>
            purchase.mutate(input, { onSuccess: () => setPurchasing(null) })
          }
        />
      )}

      {/* deleteProduct is wired for a future archive control; referencing it
          here keeps the hook honest rather than silently unused. */}
      <span className="sr-only">{deleteProduct.isPending ? "…" : ""}</span>
    </div>
  );
}

function StockBar({
  current,
  min,
  isLow,
}: {
  current: number;
  min: number;
  isLow: boolean;
}) {
  /* Scale against twice the minimum so a healthy level reads as comfortably
     past the line rather than pinned at 100%. */
  const ceiling = Math.max(min * 2, current, 1);
  const percent = Math.min(100, (current / ceiling) * 100);

  return (
    <div className="w-32">
      <div className="flex items-baseline justify-between">
        <span
          className={cn(
            "tabular text-sm font-semibold",
            isLow ? "text-warning" : "text-cream",
          )}
        >
          {current}
        </span>
        {isLow && (
          <span className="text-[0.65rem] font-medium text-warning uppercase">
            Low
          </span>
        )}
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line-soft">
        <div
          className={cn(
            "h-full rounded-full",
            isLow ? "bg-warning" : "bg-success",
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

function Th({
  children,
  align = "left",
}: {
  children: React.ReactNode;
  align?: "left" | "right";
}) {
  return (
    <th
      className={`py-2.5 pr-3 text-xs font-medium tracking-wider text-gold/75 uppercase first:pl-4 ${
        align === "right" ? "text-right" : "text-left"
      }`}
    >
      {children}
    </th>
  );
}
