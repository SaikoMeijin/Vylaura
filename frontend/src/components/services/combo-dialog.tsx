"use client";

import { useMemo, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { formatMoney } from "@/lib/format";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/field";
import { ErrorNote } from "@/components/ui/states";
import { FieldError } from "./service-dialog";
import { useAllServices, type ComboInput } from "@/hooks/use-catalog-admin";
import type { Combo, ServiceGender } from "@/types/catalog";

const MONEY = /^\d+(\.\d{1,2})?$/;

/**
 * May a service of `serviceGender` go into a combo of `comboGender`?
 *
 * A unisex combo is offered to EVERY customer, so it may only contain services
 * offered to every customer. A gendered combo may contain its own gender plus
 * unisex, matching the billing menu.
 */
function allowedGender(
  comboGender: ServiceGender,
  serviceGender: ServiceGender,
): boolean {
  if (comboGender === "unisex") return serviceGender === "unisex";
  return serviceGender === comboGender || serviceGender === "unisex";
}

const SHOWING: Record<ServiceGender, string> = {
  unisex: "Showing unisex services only - a unisex combo is offered to every customer, so everything in it must be too.",
  male: "Showing men's and unisex services.",
  female: "Showing women's and unisex services.",
};

export function ComboDialog({
  combo,
  onClose,
  onSave,
  isPending,
  error,
}: {
  combo?: Combo;
  onClose: () => void;
  onSave: (input: ComboInput) => void;
  isPending: boolean;
  error: unknown;
}) {
  const services = useAllServices();

  const [name, setName] = useState(combo?.name ?? "");
  const [gender, setGender] = useState<ServiceGender>(combo?.gender ?? "unisex");
  const [comboPrice, setComboPrice] = useState(combo?.comboPrice ?? "");
  const [picked, setPicked] = useState<{ serviceId: string; quantity: number }[]>(
    combo?.services.map((s) => ({ serviceId: s.id, quantity: s.quantity })) ??
      [],
  );
  const [touched, setTouched] = useState(false);

  const [serviceSearch, setServiceSearch] = useState("");

  const byId = useMemo(
    () => new Map((services.data ?? []).map((s) => [s.id, s])),
    [services.data],
  );

  /**
   * The list actually shown, narrowed by the combo's gender and the search box.
   *
   * GENDER, and why UNISEX IS THE STRICTEST of the three rather than the
   * loosest, which is the opposite of what it looks like:
   *
   *   Men    -> men's services + unisex
   *   Women  -> women's services + unisex
   *   Unisex -> unisex services ONLY
   *
   * At billing, combos are filtered with `[customerGender, 'unisex']`
   * (catalog.repo.ts), so a UNISEX COMBO IS OFFERED TO EVERY CUSTOMER. A
   * package that can be sold to anyone can only be built from services that can
   * be sold to anyone - otherwise a unisex combo containing a women's service
   * is offered to a male customer, and the receptionist finds out at the
   * counter.
   *
   * An earlier version of this filter showed every service for a unisex combo,
   * on the reasoning that the API does not forbid the combination. The API
   * indeed does not, but the billing filter above makes the result wrong, and
   * "nothing rejects it" is not the same as "it is correct".
   *
   * ALREADY-PICKED SERVICES ARE ALWAYS SHOWN, even when they fall outside the
   * current filter. Changing the gender after picking would otherwise hide a
   * selection that is still in the combo - it would still be saved, still be
   * priced in, and be invisible and un-untickable. They are marked instead.
   */
  const visible = useMemo(() => {
    const term = serviceSearch.trim().toLowerCase();
    return (services.data ?? []).filter((s) => {
      if (picked.some((p) => p.serviceId === s.id)) return true;
      if (!allowedGender(gender, s.gender)) return false;
      if (term.length === 0) return true;
      return (
        s.name.toLowerCase().includes(term)
        || (s.categoryName ?? "").toLowerCase().includes(term)
      );
    });
  }, [services.data, gender, serviceSearch, picked]);

  /* The list price of everything picked. The server computes savings itself,
     but showing it live stops an owner pricing a "combo" above its parts. */
  const listTotal = useMemo(() => {
    const paise = picked.reduce((sum, p) => {
      const price = byId.get(p.serviceId)?.price;
      return sum + (price ? Math.round(Number(price) * 100) * p.quantity : 0);
    }, 0);
    return (paise / 100).toFixed(2);
  }, [picked, byId]);

  const tooFew = picked.length < 2;
  const badPrice = !MONEY.test(comboPrice);
  const noName = name.trim().length === 0;
  const dearer =
    !badPrice && Number(comboPrice) >= Number(listTotal) && picked.length > 0;

  function toggle(serviceId: string) {
    setTouched(true);
    setPicked((prev) =>
      prev.some((p) => p.serviceId === serviceId)
        ? prev.filter((p) => p.serviceId !== serviceId)
        : [...prev, { serviceId, quantity: 1 }],
    );
  }

  function setQuantity(serviceId: string, quantity: number) {
    setPicked((prev) =>
      prev.map((p) =>
        p.serviceId === serviceId
          ? { ...p, quantity: Math.max(1, quantity) }
          : p,
      ),
    );
  }

  return (
    <Modal title={combo ? `Edit ${combo.name}` : "Add combo"} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
          <div className="space-y-1.5">
            <Label htmlFor="combo-name">Name</Label>
            <Input
              id="combo-name"
              autoFocus
              placeholder="e.g. Groom Package"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            {touched && noName && <FieldError message="Enter a name." />}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="combo-gender">Gender</Label>
            <Select
              id="combo-gender"
              value={gender}
              onChange={(e) => setGender(e.target.value as ServiceGender)}
            >
              <option value="unisex">Unisex</option>
              <option value="male">Men</option>
              <option value="female">Women</option>
            </Select>
          </div>
        </div>

        <div className="space-y-2">
          <Label>Services in this combo</Label>
          <p className="text-xs text-dim">
            At least two. At billing the combo price is split across these in
            proportion to their individual prices, so each stylist&apos;s
            commission still comes out right when two share the work.
          </p>

          {/* A salon menu runs to well over a hundred services. Scrolling a
              plain list to find one is not a workable way to build a package. */}
          {/* Says what the list is showing and why. Without it the basis for
              the filter is invisible, and an owner cannot tell a deliberate
              rule from a missing service. */}
          <p className="text-xs text-muted">{SHOWING[gender]}</p>

          <Input
            type="search"
            placeholder="Search services by name or category"
            aria-label="Search services"
            value={serviceSearch}
            onChange={(e) => setServiceSearch(e.target.value)}
          />

          <div className="max-h-64 overflow-y-auto rounded-lg border border-line">
            {services.isLoading ? (
              <p className="p-4 text-sm text-dim">Loading services…</p>
            ) : visible.length === 0 ? (
              <p className="p-4 text-sm text-dim">
                No services match. Try a different word, or change the gender
                above.
              </p>
            ) : (
              visible.map((s) => {
                const chosen = picked.find((p) => p.serviceId === s.id);
                /* Picked, but outside the current gender filter - shown so it
                   can be seen and removed rather than silently included. */
                const offFilter = !allowedGender(gender, s.gender);
                return (
                  <div
                    key={s.id}
                    className="flex items-center gap-3 border-b border-line-soft px-3 py-2.5 last:border-b-0"
                  >
                    <input
                      type="checkbox"
                      id={`combo-svc-${s.id}`}
                      checked={Boolean(chosen)}
                      onChange={() => toggle(s.id)}
                      className="h-4 w-4 accent-[#d4af37]"
                    />
                    <label
                      htmlFor={`combo-svc-${s.id}`}
                      className="min-w-0 flex-1 cursor-pointer"
                    >
                      <span className="block truncate text-sm text-cream">
                        {s.name}
                      </span>
                      <span className="block text-xs text-dim">
                        {s.categoryName}
                        {offFilter && (
                          <span className="text-warning">
                            {" · "}
                            {s.gender === "unisex"
                              ? "unisex"
                              : s.gender === "male"
                                ? "men's"
                                : "women's"}{" "}
                            service in a{" "}
                            {gender === "unisex"
                              ? "unisex"
                              : gender === "male"
                                ? "men's"
                                : "women's"}{" "}
                            combo
                          </span>
                        )}
                      </span>
                    </label>

                    <span className="tabular shrink-0 text-sm text-muted">
                      {formatMoney(s.price)}
                    </span>

                    {chosen && (
                      <div className="flex shrink-0 items-center gap-1 rounded-lg border border-line">
                        <button
                          type="button"
                          aria-label={`Fewer ${s.name}`}
                          onClick={() =>
                            setQuantity(s.id, chosen.quantity - 1)
                          }
                          className="px-2 py-1.5 text-dim hover:text-cream"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="tabular w-5 text-center text-xs text-cream">
                          {chosen.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label={`More ${s.name}`}
                          onClick={() =>
                            setQuantity(s.id, chosen.quantity + 1)
                          }
                          className="px-2 py-1.5 text-dim hover:text-cream"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {touched && tooFew && (
            <FieldError message="A combo needs at least two services." />
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="combo-price">Combo price</Label>
            <Input
              id="combo-price"
              inputMode="decimal"
              placeholder="1800"
              className="tabular"
              value={comboPrice}
              onChange={(e) => {
                setComboPrice(e.target.value);
                setTouched(true);
              }}
            />
            {touched && badPrice && (
              <FieldError message="Enter an amount like 1800 or 1800.00" />
            )}
          </div>

          <div className="rounded-lg border border-line px-4 py-3">
            <p className="text-xs text-dim">Bought separately</p>
            <p className="tabular text-lg font-semibold text-cream">
              {formatMoney(listTotal)}
            </p>
            {!badPrice && !dearer && picked.length > 0 && (
              <p className="tabular text-xs text-success">
                Saves{" "}
                {formatMoney(
                  (Number(listTotal) - Number(comboPrice)).toFixed(2),
                )}
              </p>
            )}
          </div>
        </div>

        {/* Not an error - the server accepts it - but almost certainly a typo,
            and it would be printed on a customer's bill as a "saving". */}
        {dearer && (
          <p className="rounded-lg border border-warning/45 bg-warning-wash px-3.5 py-2.5 text-sm text-cream">
            This combo costs the same or more than buying the services
            separately. Check the price before saving.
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
            disabled={isPending || tooFew || badPrice || noName}
            onClick={() => {
              setTouched(true);
              onSave({
                name: name.trim(),
                gender,
                comboPrice,
                services: picked,
              });
            }}
          >
            {isPending ? "Saving…" : combo ? "Save changes" : "Add combo"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
