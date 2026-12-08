import type { BenefitKind } from "./membership";

export type PaymentMethod = "cash" | "upi" | "card";
export type InvoiceStatus = "completed" | "voided";

/**
 * How a bill was tendered when it was not paid one way.
 *
 * Amounts, not percentages, and they must sum to the bill total - the server
 * refuses a split that does not, because a till that will not reconcile is
 * only fixable while the customer is still at the counter. Every method is
 * present, so summing never has to cope with a missing key.
 *
 * Null on the overwhelming majority of bills. Null is NOT the same as
 * "all of it in cash": it says nobody split this one.
 */
export type PaymentSplit = {
  cash: string;
  upi: string;
  card: string;
};

/**
 * A bill the salon missed, entered later with the date and time it happened.
 *
 * A salon-local wall clock, deliberately not an ISO instant. The server
 * resolves it against IST - sending a browser-built timestamp would be
 * whatever timezone the owner's laptop is in, and one trip abroad puts a bill
 * in the wrong day's takings.
 */
export type Backdate = {
  /** YYYY-MM-DD */
  date: string;
  /** HH:mm, 24-hour */
  time: string;
};

/**
 * What we SEND to /billing/quote and /billing/invoices.
 *
 * staffId is optional in the backend's schema, but omitting it on a service
 * line silently sets commission to 0.00 and drops the line from the
 * leaderboard entirely. This app treats it as required - see the basket
 * validation - because nothing downstream will ever report the mistake.
 */
export type BasketItem =
  | {
      type: "service";
      serviceId: string;
      quantity: number;
      staffId: string;
      /** Only for isPriceVariable services. Rejected on fixed-price ones. */
      unitPrice?: string;
      /**
       * Spend a membership benefit on this line.
       *
       * Only ever asks. The SERVER picks which benefit applies and how much it
       * covers, from the pool flags on the service - a client that could name
       * the allowance could set it, and the membership would protect nothing.
       */
      useBenefit?: boolean;
      /**
       * A tip for the stylist on this line, as a money string. Omitted when
       * there is no tip, which is most lines.
       *
       * NOT part of the bill: the server keeps it out of the subtotal, out of
       * every discount, out of the total the customer is charged, and out of
       * the commission base. It is recorded so it reaches the person who
       * earned it.
       */
      tipAmount?: string;
    }
  | {
      type: "combo";
      comboId: string;
      quantity: number;
      staffId: string;
      /** Allocated across the combo's member lines, like the combo price. */
      tipAmount?: string;
    }
  | { type: "product"; productId: string; quantity: number }
  /** A plan sold at the counter, on the bill so the fee reaches revenue. */
  | { type: "membership"; planId: string; quantity: 1 };

export type QuoteRequest = {
  customerId?: string | null;
  items: BasketItem[];
  removedDiscountRuleIds: string[];
  /**
   * Super Owner only, and it goes in the BODY here rather than the query -
   * quoteSchema declares it alongside the basket. Omitted for every other
   * role, whose branch comes from the token.
   */
  branchId?: string;
  /**
   * Set when a missed bill is being entered. The quote needs it too, because
   * discount rules are time-bound and a bill has to be quoted at the price it
   * will actually save at.
   */
  backdate?: Backdate;
};

export type AppliedDiscount = {
  /** null for a membership discount, which has no rule row behind it. */
  ruleId: string | null;
  name: string;
  /** "service" is a standing offer set on the service itself, by the owner. */
  type: "off_peak" | "seasonal" | "membership" | "service";
  percentOff: string;
  amount: string;
  /** Off-peak and seasonal are removable; membership never is. */
  removable: boolean;
};

/**
 * A priced line. NOTE: a combo arrives here already EXPANDED into one line per
 * member service, all sharing the same comboId, with the bundle price
 * allocated across them by list price. comboId is the only thing tying them
 * back together - group on it, or a "Groom Package" renders as three unrelated
 * rows the receptionist cannot remove as one.
 */
export type QuoteLine = {
  type: "service" | "product" | "membership";
  serviceId: string | null;
  productId: string | null;
  comboId: string | null;
  membershipPlanId: string | null;
  name: string;
  staffId: string | null;
  quantity: number;
  unitPrice: string;
  /**
   * What a membership benefit covered. Kept apart from discountAmount because
   * an allowance is not a discount - conflating them would inflate every
   * "what did discounting cost us" figure with money the salon agreed to
   * forgo under a plan the customer paid for.
   */
  benefitKind: BenefitKind | null;
  benefitAmount: string;
  discountAmount: string;
  lineTotal: string;
  gstRate: string;
  commissionAmount: string;
  /** The tip on this line. NOT inside lineTotal, and NOT inside the total. */
  tipAmount: string;
};

/** One benefit this bill spends. */
export type BenefitUse = {
  kind: Exclude<BenefitKind, "bill_discount">;
  serviceId: string;
  name: string;
  amount: string;
  lineIndex: number;
};

export type Quote = {
  subtotal: string;
  appliedDiscounts: AppliedDiscount[];
  /** Rules switched off by the receptionist, with what each was worth. */
  removedDiscounts: AppliedDiscount[];
  discountAmount: string;
  /** Total covered by membership benefits. Not a discount. */
  benefitTotal: string;
  benefitsUsed: BenefitUse[];
  /**
   * Royal's one-time flat benefit. Present only when the member still has it.
   *
   * `shortfall` drives the "₹99 more to unlock your ₹300 benefit" prompt, and
   * is measured on the subtotal BEFORE benefits - so spending the rest of the
   * membership can never lock this one out.
   */
  billDiscount: {
    available: boolean;
    applied: boolean;
    amount: string;
    minTotal: string;
    shortfall: string;
  } | null;
  total: string;
  /** Tips across the bill. Shown beside the total, never inside it. */
  tipTotal: string;
  /** total + tipTotal - what the customer actually hands over. */
  amountCollected: string;
  lines: QuoteLine[];
};

export type CreateInvoiceRequest = QuoteRequest & {
  /** Omitted only when paymentSplit is sent - the server needs one or the other. */
  paymentMethod?: PaymentMethod;
  /**
   * Set instead of paymentMethod when the customer paid more than one way.
   * The server derives paymentMethod from the largest component, so a split
   * bill still appears under every existing filter and report.
   */
  paymentSplit?: PaymentSplit;
  /** The total from the last quote, passed through verbatim. */
  expectedTotal: string;
};

/** 201 on a new bill, 200 on an idempotent replay. Both are success. */
export type CreatedInvoice = {
  id: string;
  invoiceNumber: string;
  total: string;
  paymentMethod: PaymentMethod;
  paymentSplit: PaymentSplit | null;
  /** When the salon served the customer - the backdated time, if backdated. */
  createdAt: string;
  /** Non-null only on a missed bill; when it was actually keyed in. */
  enteredAt: string | null;
  whatsappQueued: boolean;
  pdfUrl: string;
};

export type InvoiceListItem = {
  id: string;
  invoiceNumber: string;
  /** null for an anonymous walk-in. */
  customerName: string | null;
  customerPhone: string | null;
  totalAmount: string;
  paymentMethod: PaymentMethod;
  paymentSplit: PaymentSplit | null;
  status: InvoiceStatus;
  createdAt: string;
  /** Non-null when the bill was entered after the fact. */
  enteredAt: string | null;
  branchCode: string;
};

/** One discount, frozen onto the invoice as it stood at billing time. */
export type DiscountRecord = {
  ruleId: string | null;
  name: string;
  type: "off_peak" | "seasonal" | "membership" | "service";
  percentOff: string;
  amount: string;
};

export type InvoiceLine = {
  id: string;
  invoiceId: string;
  itemType: "service" | "product" | "combo" | "membership";
  serviceId: string | null;
  productId: string | null;
  comboId: string | null;
  /** Snapshot of the name at billing time - survives a later rename. */
  name: string;
  staffId: string | null;
  quantity: number;
  unitPrice: string;
  /** What a membership benefit covered on this line. */
  benefitAmount: string;
  discountAmount: string;
  lineTotal: string;
  gstRate: string;
  commissionAmount: string;
  /** Tip handed to this line's stylist. Outside the bill total. */
  tipAmount: string;
  /** Joined since G6. Resolves even for a staff member since removed. */
  staffName: string | null;
};

/** GET /billing/invoices/:id - fully joined since G6. */
export type InvoiceDetail = {
  invoice: {
    id: string;
    franchiseId: string;
    branchId: string;
    customerId: string | null;
    invoiceNumber: string;
    createdBy: string;
    subtotal: string;
    discountAmount: string;
    totalAmount: string;
    paymentMethod: PaymentMethod;
    paymentSplit: PaymentSplit | null;
    enteredAt: string | null;
    discountBreakdown: {
      applied: DiscountRecord[];
      removed: DiscountRecord[];
    };
    status: InvoiceStatus;
    voidedBy: string | null;
    voidedAt: string | null;
    voidReason: string | null;
    createdAt: string;
  };
  /**
   * SIBLINGS OF `invoice`, NOT FIELDS ON IT.
   *
   * These were declared inside `invoice` and the API has never sent them there.
   * TypeScript could not catch it - the type was simply wrong about the wire
   * format - so `invoice.customerName` read `undefined` on every bill and the
   * detail row rendered "Walk-in, no customer record" under every named
   * customer, with the branch line silently blank beside it.
   *
   * The shape below is the one in docs/api-contracts.md, which the server has
   * been sending all along.
   */
  /** null for an anonymous walk-in. */
  customer: { name: string; phone: string | null } | null;
  branch: { name: string; code: string };
  /** Who rang it up - NOT who performed the services. */
  createdByName: string | null;
  lines: InvoiceLine[];
};
