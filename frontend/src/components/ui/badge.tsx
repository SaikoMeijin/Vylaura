import { cn } from "@/lib/cn";
import type { CustomerCategory } from "@/types/customer";
import type { InvoiceStatus } from "@/types/billing";
import {
  TIER_LABEL,
  TIER_STYLE,
  type MembershipTier,
} from "@/types/membership";

export function Badge({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        className,
      )}
    >
      {children}
    </span>
  );
}

/**
 * ONE badge saying where a customer stands.
 *
 * Order matters, and it is not arbitrary: the membership TIER wins because it
 * is the only thing a receptionist can act on at the counter. Below that,
 * "Inactive" outranks the visit-frequency label - somebody who has not been in
 * for three months is not a Regular, whatever they were before.
 *
 * VIP is gone. It used to mean "10+ visits, or holds a membership", which the
 * tier now says properly and the visit count never said usefully.
 */
export function CustomerStanding({
  membershipTier,
  category,
  isActive,
}: {
  membershipTier: MembershipTier | null;
  category: CustomerCategory;
  isActive: boolean;
}) {
  if (membershipTier) {
    return (
      <Badge className={TIER_STYLE[membershipTier]}>
        {TIER_LABEL[membershipTier]}
      </Badge>
    );
  }
  if (!isActive) {
    return <Badge className="border-line bg-card-hover text-dim">Inactive</Badge>;
  }
  if (category === "regular") {
    return (
      <Badge className="border-success/35 bg-success-wash text-success">
        Regular
      </Badge>
    );
  }
  return <Badge className="border-line bg-card-hover text-dim">New</Badge>;
}

/** A voided invoice stays visible and stays obvious. It is never hidden. */
export function InvoiceStatusBadge({ status }: { status: InvoiceStatus }) {
  if (status === "voided") {
    return (
      <Badge className="border-error/45 bg-error-wash text-error">Voided</Badge>
    );
  }
  return (
    <Badge className="border-success/35 bg-success-wash text-success">
      Completed
    </Badge>
  );
}
