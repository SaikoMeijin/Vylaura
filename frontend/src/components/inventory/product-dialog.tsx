"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";
import { ErrorNote } from "@/components/ui/states";
import { FieldError } from "@/components/services/service-dialog";
import type { ProductInput } from "@/hooks/use-inventory";
import type { Product } from "@/types/inventory";

const MONEY = /^\d+(\.\d{1,2})?$/;

export function ProductDialog({
  product,
  onClose,
  onSave,
  isPending,
  error,
}: {
  product?: Product;
  onClose: () => void;
  onSave: (input: ProductInput) => void;
  isPending: boolean;
  error: unknown;
}) {
  const [name, setName] = useState(product?.name ?? "");
  const [brand, setBrand] = useState(product?.brand ?? "");
  const [category, setCategory] = useState(product?.category ?? "");
  const [sku, setSku] = useState(product?.sku ?? "");
  const [costPrice, setCostPrice] = useState(product?.costPrice ?? "");
  const [sellingPrice, setSellingPrice] = useState(product?.sellingPrice ?? "");
  const [mrp, setMrp] = useState(product?.mrp ?? "");
  const [touched, setTouched] = useState(false);

  const noName = name.trim().length === 0;
  const badCost = !MONEY.test(costPrice);
  const badSelling = !MONEY.test(sellingPrice);
  const badMrp = mrp.trim().length > 0 && !MONEY.test(mrp);

  /* Not an error, but almost always a mistake worth catching before it is
     sitting on a shelf being sold at a loss. */
  const losing =
    !badCost && !badSelling && Number(sellingPrice) < Number(costPrice);

  return (
    <Modal
      title={product ? `Edit ${product.name}` : "Add product"}
      onClose={onClose}
      wide
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="pr-name">Name</Label>
            <Input
              id="pr-name"
              autoFocus
              placeholder="e.g. Hair Serum 100ml"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            {touched && noName && <FieldError message="Enter a name." />}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pr-brand">Brand</Label>
            <Input
              id="pr-brand"
              placeholder="e.g. Loreal"
              value={brand ?? ""}
              onChange={(e) => setBrand(e.target.value)}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="pr-category">Category</Label>
            <Input
              id="pr-category"
              placeholder="e.g. Hair care"
              value={category ?? ""}
              onChange={(e) => setCategory(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pr-sku">SKU</Label>
            <Input
              id="pr-sku"
              className="tabular"
              value={sku ?? ""}
              onChange={(e) => setSku(e.target.value)}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="pr-cost">Cost price</Label>
            <Input
              id="pr-cost"
              inputMode="decimal"
              className="tabular"
              value={costPrice}
              onChange={(e) => {
                setCostPrice(e.target.value);
                setTouched(true);
              }}
            />
            {touched && badCost && <FieldError message="e.g. 250 or 250.00" />}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pr-selling">Selling price</Label>
            <Input
              id="pr-selling"
              inputMode="decimal"
              className="tabular"
              value={sellingPrice}
              onChange={(e) => {
                setSellingPrice(e.target.value);
                setTouched(true);
              }}
            />
            {touched && badSelling && (
              <FieldError message="e.g. 400 or 400.00" />
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pr-mrp">MRP (optional)</Label>
            <Input
              id="pr-mrp"
              inputMode="decimal"
              className="tabular"
              value={mrp ?? ""}
              onChange={(e) => setMrp(e.target.value)}
            />
            {touched && badMrp && <FieldError message="e.g. 450 or 450.00" />}
          </div>
        </div>

        <p className="text-xs text-dim">
          Selling price is GST-inclusive, and products are never discounted at
          billing.
        </p>

        {losing && (
          <p className="rounded-lg border border-warning/45 bg-warning-wash px-3.5 py-2.5 text-sm text-cream">
            The selling price is below the cost price. Check both before saving.
          </p>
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
            disabled={
              isPending || noName || badCost || badSelling || badMrp
            }
            onClick={() => {
              setTouched(true);
              onSave({
                name: name.trim(),
                brand: brand?.trim() || null,
                category: category?.trim() || null,
                sku: sku?.trim() || null,
                costPrice,
                sellingPrice,
                mrp: mrp?.trim() || null,
              });
            }}
          >
            {isPending ? "Saving…" : product ? "Save changes" : "Add product"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
