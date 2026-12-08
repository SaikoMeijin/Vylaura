"use client";

import { useState } from "react";
import { useForm, type UseFormRegister } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/field";
import { ErrorNote } from "@/components/ui/states";
import { fieldErrors } from "@/lib/api/errors";
import {
  useCategories,
  useCreateCategory,
  type ServiceInput,
} from "@/hooks/use-catalog-admin";
import type { Service } from "@/types/catalog";

/**
 * Mirrors createServiceSchema on the backend. Keeping the rules identical
 * means the receptionist sees the problem before a round trip - but the server
 * still validates, so this is a courtesy rather than the guard.
 */
const schema = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(120),
  categoryId: z.string().uuid("Choose a category."),
  gender: z.enum(["male", "female", "unisex"]),
  price: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, "Enter an amount like 499 or 499.00"),
  isPriceVariable: z.boolean(),
  discountPercent: z
    .string()
    .regex(/^\d{1,3}(\.\d{1,2})?$/, "Enter a percentage like 10 or 12.50")
    .refine((v) => Number(v) <= 100, "A discount cannot be more than 100%."),
  /* Which membership benefit may be spent here. See the fieldset below. */
  isBasicHaircut: z.boolean(),
  inStandardPool: z.boolean(),
  inPremiumPool: z.boolean(),
});

type FormValues = z.infer<typeof schema>;

export function ServiceDialog({
  service,
  onClose,
  onSave,
  isPending,
  error,
}: {
  /** Undefined when creating. */
  service?: Service;
  onClose: () => void;
  onSave: (input: ServiceInput) => void;
  isPending: boolean;
  error: unknown;
}) {
  const categories = useCategories();
  const createCategory = useCreateCategory();

  /*
   * THE CATEGORY DEADLOCK.
   *
   * A service must have a category, and a brand-new franchise is seeded with
   * none. Without a way to make one from here, an owner who has not imported a
   * menu opens this dialog to an empty dropdown and cannot save anything - the
   * server has always accepted POST /service-categories, nothing ever called
   * it.
   *
   * Inline rather than a separate screen: needing a category is only ever
   * discovered at this exact moment, and sending someone to Settings to make
   * one loses the half-filled service they were typing.
   */
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const noCategoriesYet =
    !categories.isLoading && (categories.data ?? []).length === 0;

  function saveCategory() {
    const name = (newCategory ?? "").trim();
    if (!name) return;
    createCategory.mutate(name, {
      onSuccess: (category) => {
        // Select what was just created, so the owner carries straight on with
        // the service rather than having to find it in the list.
        form.setValue("categoryId", category.id, { shouldValidate: true });
        setNewCategory(null);
      },
    });
  }

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: service?.name ?? "",
      categoryId: service?.categoryId ?? "",
      gender: service?.gender ?? "unisex",
      price: service?.price ?? "",
      isPriceVariable: service?.isPriceVariable ?? false,
      discountPercent: service?.discountPercent ?? "0.00",
      isBasicHaircut: service?.isBasicHaircut ?? false,
      inStandardPool: service?.inStandardPool ?? false,
      inPremiumPool: service?.inPremiumPool ?? false,
    },
  });

  /* Field-level errors from a 400 VALIDATION_FAILED, attached to the inputs
     they belong to rather than dumped in a banner. */
  const serverFields = fieldErrors(error);

  /*
   * What the customer will actually pay, worked out as the owner types.
   *
   * A percentage is not a price, and "15%" off an odd number is not something
   * anybody computes in their head at the counter. Showing the result is what
   * turns this field from a setting into a decision.
   *
   * Rounded to the paisa the same way the server does - half-up - so the
   * figure here is the figure on the bill.
   */
  const watchedPrice = form.watch("price");
  const watchedDiscount = form.watch("discountPercent");
  const discountPreview = (() => {
    const price = Number(watchedPrice);
    const percent = Number(watchedDiscount);
    if (!Number.isFinite(price) || !Number.isFinite(percent)) return null;
    if (price <= 0 || percent <= 0 || percent > 100) return null;
    const pricePaise = Math.round(price * 100);
    const offPaise = Math.round((pricePaise * Math.round(percent * 100)) / 10000);
    const net = ((pricePaise - offPaise) / 100).toFixed(2);
    return `Customer pays ₹${net} — ₹${(offPaise / 100).toFixed(2)} off`;
  })();

  return (
    <Modal
      title={service ? `Edit ${service.name}` : "Add service"}
      onClose={onClose}
    >
      <form
        onSubmit={form.handleSubmit((values) => onSave(values))}
        className="space-y-4"
      >
        <div className="space-y-1.5">
          <Label htmlFor="svc-name">Name</Label>
          <Input
            id="svc-name"
            autoFocus
            placeholder="e.g. Haircut - Men"
            {...form.register("name")}
          />
          <FieldError
            message={form.formState.errors.name?.message ?? serverFields.name}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="svc-category">Category</Label>

            {newCategory === null ? (
              <>
                <Select id="svc-category" {...form.register("categoryId")}>
                  <option value="">
                    {categories.isLoading
                      ? "Loading…"
                      : noCategoriesYet
                        ? "No categories yet"
                        : "Choose…"}
                  </option>
                  {(categories.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
                <button
                  type="button"
                  onClick={() => setNewCategory("")}
                  className="text-xs text-gold underline-offset-4 hover:underline"
                >
                  + New category
                </button>
              </>
            ) : (
              <div className="space-y-1.5">
                <div className="flex gap-2">
                  <Input
                    autoFocus
                    placeholder="e.g. Hair, Skin, Nails"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    /* Enter must not submit the half-filled service form. */
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        saveCategory();
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="primary"
                    onClick={saveCategory}
                    disabled={!newCategory.trim() || createCategory.isPending}
                  >
                    {createCategory.isPending ? "Adding…" : "Add"}
                  </Button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNewCategory(null);
                    createCategory.reset();
                  }}
                  className="text-xs text-dim underline-offset-4 hover:text-gold hover:underline"
                >
                  Cancel
                </button>
                {/* A duplicate name comes back as 409 with a usable message. */}
                <ErrorNote error={createCategory.error} />
              </div>
            )}

            <FieldError
              message={
                form.formState.errors.categoryId?.message ??
                serverFields.categoryId
              }
            />

            {/* Said plainly, because an empty dropdown otherwise reads as the
                page being broken rather than as nothing having been set up. */}
            {noCategoriesYet && newCategory === null && (
              <p className="text-xs text-dim">
                No categories yet. Add one to group this service under.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="svc-gender">Gender</Label>
            <Select id="svc-gender" {...form.register("gender")}>
              <option value="unisex">Unisex</option>
              <option value="male">Men</option>
              <option value="female">Women</option>
            </Select>
            <p className="text-xs text-dim">
              Unisex services show for every customer.
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="svc-price">Price</Label>
          <Input
            id="svc-price"
            inputMode="decimal"
            placeholder="499"
            className="tabular"
            {...form.register("price")}
          />
          <FieldError
            message={form.formState.errors.price?.message ?? serverFields.price}
          />
          <p className="text-xs text-dim">
            GST-inclusive. No tax is added anywhere in the app.
          </p>
        </div>

        {/*
          * A STANDING DISCOUNT ON THIS SERVICE.
          *
          * Deliberately worded as what it DOES, not as a number. The one thing
          * an owner has to understand before setting it is that it replaces
          * the off-peak or seasonal offer on this line rather than adding to
          * it - otherwise the first discounted bill during a live offer reads
          * as a bug.
          */}
        <div className="space-y-1.5">
          <Label htmlFor="svc-discount">Discount on this service (%)</Label>
          <Input
            id="svc-discount"
            inputMode="decimal"
            placeholder="0"
            className="tabular"
            {...form.register("discountPercent")}
          />
          <FieldError
            message={
              form.formState.errors.discountPercent?.message ??
              serverFields.discountPercent
            }
          />
          <p className="text-xs text-dim">
            Leave at 0 for no offer. It comes off automatically every time this
            service is billed, and it REPLACES any off-peak or seasonal offer on
            this line - a customer never gets two discounts on one service.
          </p>
          {discountPreview && (
            <p className="tabular text-xs text-gold">{discountPreview}</p>
          )}
        </div>

        <label className="flex items-start gap-3 rounded-lg border border-line p-3">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-[#d4af37]"
            {...form.register("isPriceVariable")}
          />
          <span>
            <span className="block text-sm text-cream">
              Price varies by the job
            </span>
            <span className="block text-xs text-dim">
              For &quot;starting at&quot; services like straightening. The
              receptionist types the real amount at billing, and the price above
              becomes the minimum they can charge.
            </span>
          </span>
        </label>

        {/*
          * MEMBERSHIP BENEFIT POOLS.
          *
          * These cannot be inferred. "Haircut & Styling" holds a Rs 149 kids
          * cut, a Rs 2,499 perm and a Rs 199 hair wash, so only the owner can
          * say which of them a membership should cover.
          *
          * The two pools are independent on purpose: D-Tan is a standard
          * benefit on Silver and Gold and a premium one on Royal, so it
          * belongs to both.
          */}
        <fieldset className="space-y-2 rounded-lg border border-line p-3">
          <legend className="px-1 text-xs font-medium text-dim">
            Membership benefits
          </legend>

          <PoolToggle
            label="Counts as a basic haircut"
            hint="Redeemable against a tier's free haircuts. Leave off for advanced cuts, where a member pays the difference above the allowance."
            register={form.register("isBasicHaircut")}
          />
          <PoolToggle
            label="In the standard benefit pool"
            hint="Silver and Gold Pick Any benefits. Meant for low-cost grooming: hair wash, head massage, threading, face scrub."
            register={form.register("inStandardPool")}
          />
          <PoolToggle
            label="In the premium benefit pool"
            hint="Royal Pick Any benefits. Higher-value work, still capped by the premium allowance so keratin and colour stay chargeable."
            register={form.register("inPremiumPool")}
          />
        </fieldset>

        <ErrorNote error={error} />

        <div className="flex gap-2 pt-1">
          <Button type="button" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            className="flex-1"
            disabled={isPending}
          >
            {isPending ? "Saving…" : service ? "Save changes" : "Add service"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** One benefit-pool checkbox. Three of these, so the markup lives once. */
function PoolToggle({
  label,
  hint,
  register,
}: {
  label: string;
  hint: string;
  register: ReturnType<UseFormRegister<FormValues>>;
}) {
  return (
    <label className="flex items-start gap-3">
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4 accent-[#d4af37]"
        {...register}
      />
      <span>
        <span className="block text-sm text-cream">{label}</span>
        <span className="block text-xs leading-relaxed text-dim">{hint}</span>
      </span>
    </label>
  );
}

export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="text-xs text-error">{message}</p>;
}
