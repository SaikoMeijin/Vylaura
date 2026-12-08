"use client";

import { useState } from "react";
import { formatMoney } from "@/lib/format";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";
import { ErrorNote } from "@/components/ui/states";
import { FieldError } from "@/components/services/service-dialog";
import type { Product } from "@/types/inventory";

const MONEY = /^\d+(\.\d{1,2})?$/;

/**
 * Records stock coming IN. Stock goes OUT through billing only - there is no
 * manual "reduce stock" anywhere, which is what keeps the ledger honest.
 */
export function PurchaseDialog({
  product,
  onClose,
  onSave,
  isPending,
  error,
}: {
  product: Product;
  onClose: () => void;
  onSave: (input: {
    productId: string;
    quantity: number;
    unitCost?: string | null;
    notes?: string | null;
  }) => void;
  isPending: boolean;
  error: unknown;
}) {
  const [quantity, setQuantity] = useState("1");
  const [unitCost, setUnitCost] = useState(product.costPrice);
  const [notes, setNotes] = useState("");
  const [touched, setTouched] = useState(false);

  const qty = Number(quantity);
  const badQty = !Number.isInteger(qty) || qty < 1;
  const badCost = unitCost.trim().length > 0 && !MONEY.test(unitCost);

  return (
    <Modal title={`Add stock · ${product.name}`} onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-lg border border-line bg-card-hover px-3.5 py-2.5">
          <p className="tabular text-sm text-cream">
            {product.currentStock} in stock now
          </p>
          {!badQty && (
            <p className="tabular text-xs text-success">
              → {product.currentStock + qty} after this purchase
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="pu-qty">Quantity received</Label>
          <Input
            id="pu-qty"
            inputMode="numeric"
            autoFocus
            className="tabular"
            value={quantity}
            onChange={(e) => {
              setQuantity(e.target.value);
              setTouched(true);
            }}
          />
          {touched && badQty && (
            <FieldError message="Enter a whole number, at least 1." />
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="pu-cost">Unit cost (optional)</Label>
          <Input
            id="pu-cost"
            inputMode="decimal"
            className="tabular"
            value={unitCost}
            onChange={(e) => setUnitCost(e.target.value)}
          />
          {touched && badCost && <FieldError message="e.g. 250 or 250.00" />}
          <p className="text-xs text-dim">
            Defaults to the product&apos;s cost price of{" "}
            {formatMoney(product.costPrice)}.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="pu-notes">Notes (optional)</Label>
          <Input
            id="pu-notes"
            placeholder="e.g. Invoice #4417 from the distributor"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <ErrorNote error={error} />

        <div className="flex gap-2 pt-1">
          <Button type="button" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            className="flex-1"
            disabled={isPending || badQty || badCost}
            onClick={() => {
              setTouched(true);
              onSave({
                productId: product.id,
                quantity: qty,
                unitCost: unitCost.trim() || null,
                notes: notes.trim() || null,
              });
            }}
          >
            {isPending ? "Saving…" : "Add stock"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
