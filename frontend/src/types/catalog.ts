import type { Gender } from "./customer";

export type ServiceGender = Gender | "unisex";

export type ServiceCategory = {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  serviceCount: number;
};

/** GET /services - already sorted by categorySortOrder, then name. */
export type Service = {
  id: string;
  name: string;
  price: string;
  gender: ServiceGender;
  /**
   * "Starting at" services - straightening, perming, anything priced by hair
   * length. When true the receptionist must enter the real amount, and `price`
   * is the MINIMUM the server will accept. Send it as `unitPrice` on the
   * basket item; sending unitPrice on a fixed-price service is rejected.
   */
  isPriceVariable: boolean;
  /**
   * A STANDING DISCOUNT on this service, "0.00" for none.
   *
   * Applies automatically whenever the service is billed, and SUPPRESSES
   * off-peak and seasonal on its own line - a customer never receives two
   * discounts on one item. Other lines on the same bill discount normally.
   */
  discountPercent: string;
  /**
   * MEMBERSHIP BENEFIT POOLS, set by the owner per service.
   *
   * Not derivable from the category - "Haircut & Styling" holds a kids cut, a
   * perm and a hair wash. The two pools are independent and overlap on
   * purpose: D-Tan is standard on Silver/Gold and premium on Royal.
   */
  isBasicHaircut: boolean;
  inStandardPool: boolean;
  inPremiumPool: boolean;
  isActive: boolean;
  /** null = available at every branch. */
  branchId: string | null;
  categoryId: string;
  categoryName: string;
  categorySortOrder: number;
};

export type ComboService = {
  id: string;
  name: string;
  price: string;
  quantity: number;
};

export type Combo = {
  id: string;
  name: string;
  gender: ServiceGender;
  comboPrice: string;
  /** Computed by the server, not stored. */
  originalPrice: string;
  savings: string;
  branchId: string | null;
  isActive: boolean;
  services: ComboService[];
};

export type DiscountRuleType = "off_peak" | "seasonal";

export type DiscountRule = {
  id: string;
  type: DiscountRuleType;
  name: string;
  percentOff: string;
  /** 0 = Sunday .. 6 = Saturday. null = every day. */
  daysOfWeek: number[] | null;
  startTime: string | null;
  endTime: string | null;
  startsOn: string | null;
  endsOn: string | null;
  isActive: boolean;
};

/** GET /discount-rules/applicable - only what is live right now. */
export type ApplicableRule = {
  id: string;
  name: string;
  type: DiscountRuleType;
  percentOff: string;
};
