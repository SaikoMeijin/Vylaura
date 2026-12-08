import { allocate, fromPaise, percentOf, toPaise, type Paise } from '../../lib/money.js'

/**
 * Pure pricing engine. No database, no Express, no clock.
 *
 * Everything it needs is passed in, which is what makes the maths testable -
 * and this is the code most worth testing, because wrong discount or
 * commission arithmetic looks completely plausible in review and costs the
 * client real money every single day.
 *
 * ---------------------------------------------------------------------------
 * RULES ENCODED HERE (change these deliberately, not by accident):
 *
 * 1. Discounts apply to SERVICE and COMBO lines only, never to products and
 *    never to a membership being sold. Retail products have thin margins and a
 *    printed MRP; a membership fee is not a discountable purchase.
 *
 * 2. Rule discounts stack ADDITIVELY when several are applied: off-peak 15% +
 *    seasonal 10% = 25% off the discountable subtotal, not 23.5% compounded.
 *    Additive is what a receptionist can explain at the counter, and the total
 *    is capped at 100% so a misconfigured pair can never produce a negative
 *    bill.
 *
 *    IN PRACTICE ONLY ONE EVER ARRIVES. The service layer refuses a basket
 *    with two applicable rules left on - see assertSingleDiscount() in
 *    billing.service.ts. This engine keeps the stacking maths because it is
 *    what makes that cap provable, and because the rule about how many may
 *    apply is a policy question, not an arithmetic one.
 *
 * 3. Rule-based discounts (off-peak, seasonal) are REMOVABLE - the
 *    receptionist is the final authority.
 *
 * 4. A combo price is allocated across its services in proportion to their
 *    individual list prices, so per-staff commission still works when two
 *    barbers share one combo.
 *
 * 5. Commission is commissionRate % of the line AFTER discount but BEFORE the
 *    membership allowance, and is frozen onto the invoice line at billing
 *    time. A discount is money the salon gave away; an allowance is money the
 *    customer already paid for, and the stylist did the work either way.
 *
 * ---------------------------------------------------------------------------
 * MEMBERSHIP - benefits, not a percentage.
 *
 * There is deliberately NO blanket membership discount. A membership grants
 * ALLOWANCES: a redemption covers up to the tier allowance for that benefit
 * and the customer pays any difference. That is what keeps a Rs 999 advanced
 * cut worth selling to a member holding a Rs 299 haircut benefit.
 *
 * 6. A benefit covers ONE UNIT of a line: min(unitPrice, allowance). Two free
 *    haircuts on one bill are two lines, which is also what makes each
 *    redemption individually recordable.
 *
 * 7. Benefits are chosen at REDEMPTION, not at purchase, and never apply to a
 *    combo - a bundle already carries its own discount, and stacking an
 *    allowance on an allocated share is not explainable at the counter.
 *
 * 8. Rule discounts apply to what is LEFT after a benefit, so the salon never
 *    pays a percentage on money it has already given away.
 *
 * 9. The Royal one-time bill discount is measured on the subtotal BEFORE
 *    benefits - what the customer actually ordered - so using the rest of the
 *    membership cannot push them under the threshold. It SUPPRESSES rule
 *    discounts on that bill; nothing else about a membership does.
 *
 * 10. A SERVICE MAY CARRY ITS OWN STANDING DISCOUNT, set by the owner on the
 *    service. It comes off that line automatically, ALWAYS - it is a price the
 *    owner set, not something the receptionist chooses.
 *
 *    A rule discount may then be applied ON TOP, and it bites what is LEFT
 *    after the service offer rather than the gross. Sequential, not additive:
 *    a 5% service offer plus a 15% off-peak is 19.25% off, not 20%, and it can
 *    never reach 100% by accident. This is the client's decision - whether the
 *    off-peak offer is given at all remains entirely the owner's call, and the
 *    receptionist still has to apply it deliberately, so nothing stacks by
 *    itself.
 *
 *    Both are taken AFTER the membership allowance, on what is left, for the
 *    same reason: the salon never discounts money it has already been paid. A
 *    service offer never applies inside a COMBO - a bundle already carries its
 *    own discount, and stacking a service offer on an allocated share is not
 *    explainable at the counter.
 *
 * 11. A TIP TOUCHES NONE OF THE ABOVE. It rides alongside a line and is
 *    reported alongside the total: never in the subtotal, never discounted,
 *    never covered by a benefit, and never in the commission base. A tip is
 *    the customer's money going to the stylist, not the salon's revenue - and
 *    a salon must not pay a percentage of a tip it never received.
 *
 *    A tip on a COMBO is allocated across the expanded member lines on the
 *    same weights as the combo price, so the parts sum to exactly what was
 *    typed in and two barbers sharing a bundle each get their share.
 * ---------------------------------------------------------------------------
 */

export type BenefitKind = 'haircut' | 'standard' | 'premium'

export type PricingItem =
  | {
      kind: 'service'
      serviceId: string
      name: string
      listPrice: string
      quantity: number
      staffId: string | null
      gstRate: string
      /** The receptionist asked to spend a membership benefit on this line. */
      useBenefit?: boolean
      isBasicHaircut?: boolean
      inStandardPool?: boolean
      inPremiumPool?: boolean
      /** Money string. Absent means no tip, which is most lines. */
      tipAmount?: string
      /** The service's own standing discount, "0.00" when it has none. */
      discountPercent?: string
    }
  | {
      kind: 'product'
      productId: string
      name: string
      listPrice: string
      quantity: number
      gstRate: string
    }
  | {
      kind: 'combo'
      comboId: string
      name: string
      comboPrice: string
      quantity: number
      staffId: string | null
      services: { serviceId: string; name: string; listPrice: string; quantity: number; gstRate: string }[]
      /** Allocated across the expanded member lines, like the combo price. */
      tipAmount?: string
    }
  | {
      /** A plan being sold at the counter. Rides on the bill like anything else. */
      kind: 'membership'
      planId: string
      name: string
      price: string
      quantity: number
    }

export type ActiveRule = {
  id: string
  name: string
  type: 'off_peak' | 'seasonal'
  percentOff: string
}

/** The live membership, as it stands before this bill. */
export type MembershipContext = {
  membershipId: string
  planName: string
  tier: 'silver' | 'gold' | 'royal'
  haircutsRemaining: number
  standardPicksRemaining: number
  premiumPicksRemaining: number
  haircutAllowance: string
  standardAllowance: string
  premiumAllowance: string
  billDiscountAmount: string
  billDiscountMinTotal: string
  billDiscountUsed: boolean
  /**
   * A flat percentage off, for plans sold that way instead of on allowances.
   * "0.00" on every tier this product shipped with, and zero means the
   * allowance model behaves exactly as before.
   */
  discountPercent: string
  /**
   * Services already spent on a standard or premium pick. The same benefit
   * cannot be taken twice, and this is how that is answered rather than
   * guessed. Free haircuts are exempt - two Gold haircuts may well be the
   * same cut on two visits.
   */
  redeemedServiceIds: string[]
}

export type PricingInput = {
  items: PricingItem[]
  /** Rules already filtered to those active right now for this branch. */
  activeRules: ActiveRule[]
  /** Rule ids the receptionist switched off. */
  removedRuleIds: string[]
  membership: MembershipContext | null
  /** staffId -> commission rate, e.g. { "uuid": "5.00" }. */
  commissionRates: Record<string, string>
}

export type PricedLine = {
  type: 'service' | 'product' | 'membership'
  serviceId: string | null
  productId: string | null
  comboId: string | null
  membershipPlanId: string | null
  name: string
  staffId: string | null
  quantity: number
  unitPrice: string
  /** What a membership benefit covered on this line. */
  benefitKind: BenefitKind | null
  benefitAmount: string
  discountAmount: string
  lineTotal: string
  gstRate: string
  commissionAmount: string
  /** Tip on this line. NOT in lineTotal, and NOT in the invoice total. */
  tipAmount: string
}

export type AppliedDiscount = {
  /** null for the membership bill discount, which has no rule row behind it. */
  ruleId: string | null
  name: string
  /** 'service' is a standing discount set on the service itself. */
  type: 'off_peak' | 'seasonal' | 'membership' | 'service'
  percentOff: string
  amount: string
  removable: boolean
}

/** One benefit actually spent, ready for the redemption ledger. */
export type BenefitUse = {
  kind: BenefitKind
  serviceId: string
  name: string
  amount: string
  /** Index into lines, so the caller can tie it to the inserted row. */
  lineIndex: number
}

export type PricingResult = {
  subtotal: string
  appliedDiscounts: AppliedDiscount[]
  /**
   * Rules that WOULD have applied but the receptionist switched off, with what
   * each was worth. Stored on the invoice so an owner can later tell "the
   * off-peak window had closed" apart from "the receptionist removed it", and
   * so Reports can answer what discounting actually costs.
   */
  removedDiscounts: AppliedDiscount[]
  discountAmount: string
  /** Total covered by membership benefits. Not a discount - an allowance. */
  benefitTotal: string
  benefitsUsed: BenefitUse[]
  /** Drives the "Rs 99 more to unlock your Rs 300 benefit" prompt. */
  billDiscount: {
    available: boolean
    applied: boolean
    amount: string
    minTotal: string
    /** What still has to be added to reach the threshold. "0.00" once met. */
    shortfall: string
  } | null
  total: string
  /** Tips across the whole bill. Shown beside the total, never inside it. */
  tipTotal: string
  /**
   * What the customer actually hands over: total + tipTotal.
   *
   * Its own field rather than left to each screen to add up, because the
   * person taking cash needs one figure, and two places computing it is two
   * places for it to disagree.
   */
  amountCollected: string
  lines: PricedLine[]
}

type WorkingLine = {
  type: 'service' | 'product' | 'membership'
  serviceId: string | null
  productId: string | null
  comboId: string | null
  membershipPlanId: string | null
  name: string
  staffId: string | null
  quantity: number
  /** Effective unit price - for combo members this is the allocated share. */
  unitPaise: Paise
  grossPaise: Paise
  discountable: boolean
  /** Eligible to carry a membership benefit. Combos and products never are. */
  benefitEligible: boolean
  isBasicHaircut: boolean
  inStandardPool: boolean
  inPremiumPool: boolean
  wantsBenefit: boolean
  gstRate: string
  benefitKind: BenefitKind | null
  benefitPaise: Paise
  /** The RULE/membership share allocated to this line. */
  discountPaise: Paise
  /** The service's own discount. Kept apart so step 4 cannot overwrite it. */
  serviceDiscountPercent: string
  serviceDiscountPaise: Paise
  tipPaise: Paise
}

/** Step 1: flatten the basket, expanding combos into their member services. */
function expand(items: PricingItem[]): WorkingLine[] {
  const lines: WorkingLine[] = []

  const base = {
    serviceId: null,
    productId: null,
    comboId: null,
    membershipPlanId: null,
    staffId: null,
    benefitEligible: false,
    isBasicHaircut: false,
    inStandardPool: false,
    inPremiumPool: false,
    wantsBenefit: false,
    benefitKind: null,
    benefitPaise: 0,
    discountPaise: 0,
    serviceDiscountPercent: '0.00',
    serviceDiscountPaise: 0,
    tipPaise: 0,
  }

  for (const item of items) {
    if (item.kind === 'service') {
      const unit = toPaise(item.listPrice)
      lines.push({
        ...base,
        type: 'service',
        serviceId: item.serviceId,
        name: item.name,
        staffId: item.staffId,
        quantity: item.quantity,
        unitPaise: unit,
        grossPaise: unit * item.quantity,
        discountable: true,
        benefitEligible: true,
        isBasicHaircut: Boolean(item.isBasicHaircut),
        inStandardPool: Boolean(item.inStandardPool),
        inPremiumPool: Boolean(item.inPremiumPool),
        wantsBenefit: Boolean(item.useBenefit),
        gstRate: item.gstRate,
        // Per LINE, not per unit: the box sits beside the line and the
        // receptionist types what was handed over.
        tipPaise: toPaise(item.tipAmount ?? '0'),
        serviceDiscountPercent: item.discountPercent ?? '0.00',
      })
      continue
    }

    if (item.kind === 'product') {
      const unit = toPaise(item.listPrice)
      lines.push({
        ...base,
        type: 'product',
        productId: item.productId,
        name: item.name,
        quantity: item.quantity,
        unitPaise: unit,
        grossPaise: unit * item.quantity,
        discountable: false,
        gstRate: item.gstRate,
      })
      continue
    }

    if (item.kind === 'membership') {
      const unit = toPaise(item.price)
      lines.push({
        ...base,
        type: 'membership',
        membershipPlanId: item.planId,
        name: item.name,
        quantity: item.quantity,
        unitPaise: unit,
        grossPaise: unit * item.quantity,
        // Never discounted, never benefit-bearing, and excluded from the bill
        // discount threshold: joining is not spending at the salon.
        discountable: false,
        gstRate: '0.00',
      })
      continue
    }

    // Combo: allocate the bundle price across member services by list price,
    // so each barber share of the work is priced and commissioned correctly.
    const comboPaise = toPaise(item.comboPrice)
    const weights = item.services.map((s) => toPaise(s.listPrice) * s.quantity)
    const shares = allocate(comboPaise, weights)

    /*
     * The tip is split on the SAME weights as the combo price, so the shares
     * sum to exactly what was typed in - no paisa invented and none lost,
     * which is the guarantee `allocate` gives the price itself.
     */
    const comboTipPaise = toPaise(item.tipAmount ?? '0')
    const tipShares = comboTipPaise > 0
      ? allocate(comboTipPaise, weights)
      : item.services.map(() => 0)

    item.services.forEach((s, i) => {
      const share = shares[i]!
      lines.push({
        ...base,
        type: 'service',
        serviceId: s.serviceId,
        comboId: item.comboId,
        name: s.name,
        staffId: item.staffId,
        quantity: s.quantity * item.quantity,
        unitPaise: Math.round(share / s.quantity),
        grossPaise: share * item.quantity,
        discountable: true,
        gstRate: s.gstRate,
        tipPaise: tipShares[i]!,
      })
    })
  }

  return lines
}

/**
 * Step 2: spend membership benefits.
 *
 * Walks the basket in order and takes the first benefit each eligible line
 * qualifies for, deducting from a local copy of the remaining counters so one
 * bill cannot spend the same credit twice.
 *
 * Priority is haircut, then standard, then premium. In practice the tiers do
 * not overlap - Silver and Gold hold only standard picks, Royal only premium -
 * so the order only decides what happens when a basic haircut also sits in a
 * pool, where covering it as a haircut is both cheaper for the salon to honour
 * and what the customer expects.
 */
function applyBenefits(
  lines: WorkingLine[],
  membership: MembershipContext | null,
): BenefitUse[] {
  if (!membership) return []

  let haircuts = membership.haircutsRemaining
  let standard = membership.standardPicksRemaining
  let premium = membership.premiumPicksRemaining
  const spentOn = new Set(membership.redeemedServiceIds)

  const used: BenefitUse[] = []

  lines.forEach((line, index) => {
    if (!line.wantsBenefit || !line.benefitEligible || !line.serviceId) return

    let kind: BenefitKind | null = null
    let allowance = '0'

    if (line.isBasicHaircut && haircuts > 0) {
      kind = 'haircut'
      allowance = membership.haircutAllowance
      haircuts -= 1
    } else if (line.inStandardPool && standard > 0 && !spentOn.has(line.serviceId)) {
      kind = 'standard'
      allowance = membership.standardAllowance
      standard -= 1
      spentOn.add(line.serviceId)
    } else if (line.inPremiumPool && premium > 0 && !spentOn.has(line.serviceId)) {
      kind = 'premium'
      allowance = membership.premiumAllowance
      premium -= 1
      spentOn.add(line.serviceId)
    }

    if (!kind) return

    // One unit, capped at the allowance. The customer pays the rest.
    const covered = Math.min(line.unitPaise, toPaise(allowance))
    if (covered <= 0) return

    line.benefitKind = kind
    line.benefitPaise = covered
    used.push({
      kind,
      serviceId: line.serviceId,
      name: line.name,
      amount: fromPaise(covered),
      lineIndex: index,
    })
  })

  return used
}

export function price(input: PricingInput): PricingResult {
  const lines = expand(input.items)

  const subtotalPaise = lines.reduce((sum, l) => sum + l.grossPaise, 0)

  // Step 2: membership benefits, before anything percentage-based.
  const benefitsUsed = applyBenefits(lines, input.membership)
  const benefitPaise = lines.reduce((sum, l) => sum + l.benefitPaise, 0)

  /*
   * Step 2b: the service's OWN standing discount.
   *
   * Taken on what is left after the allowance, never on the gross - the salon
   * does not discount money the customer already paid for through a plan.
   *
   * A line that takes one is CLAIMED: it is excluded from the rule-discount
   * base below and from the allocation in step 4, so off-peak, seasonal and
   * the membership percentage all skip it. That is what makes "one discount
   * per item" true rather than merely usual.
   *
   * Never inside a combo - `discountable && !comboId`. A bundle already
   * carries its own discount and stacking an offer on an allocated share is
   * not explainable at the counter.
   */
  for (const l of lines) {
    if (!l.discountable || l.comboId) continue
    const percent = Number(l.serviceDiscountPercent)
    if (!Number.isFinite(percent) || percent <= 0) continue
    const base = l.grossPaise - l.benefitPaise
    if (base <= 0) continue
    l.serviceDiscountPaise = percentOf(base, Math.min(percent, 100).toFixed(2))
  }

  const serviceDiscountPaise = lines.reduce((sum, l) => sum + l.serviceDiscountPaise, 0)

  /**
   * What is still discountable on a line: gross, less the allowance already
   * spent on it, less the service's own offer.
   *
   * Subtracting the service offer rather than EXCLUDING the line is what lets
   * a receptionist apply off-peak on top of it. Excluding it meant the Apply
   * button computed zero and appeared to do nothing, which is indistinguishable
   * from a broken control.
   */
  const remainingOn = (l: WorkingLine) =>
    l.grossPaise - l.benefitPaise - l.serviceDiscountPaise

  /**
   * The Royal one-time bill discount.
   *
   * The threshold reads the subtotal of everything the customer ordered EXCEPT
   * a membership being sold, and before any benefit comes off - answering
   * "did they spend Rs 749 with us", which is the question the rule asks.
   */
  const m = input.membership
  const thresholdBasePaise = lines
    .filter((l) => l.type !== 'membership')
    .reduce((sum, l) => sum + l.grossPaise, 0)

  /*
   * A PERCENTAGE PLAN AND A BILL-DISCOUNT PLAN ARE ALTERNATIVES.
   *
   * Both are membership benefits, and applying both would be two of them on one
   * bill. A percentage takes precedence and the bill discount is ignored, which
   * is checked before either is worked out so the two can never both land.
   */
  const membershipPercent = m ? Number(m.discountPercent) : 0
  const percentPlan = Number.isFinite(membershipPercent) && membershipPercent > 0

  const billDiscountAmountPaise = m ? toPaise(m.billDiscountAmount) : 0
  const billDiscountMinPaise = m ? toPaise(m.billDiscountMinTotal) : 0
  const billDiscountAvailable = Boolean(
    m && billDiscountAmountPaise > 0 && !m.billDiscountUsed && !percentPlan,
  )
  const billDiscountApplies =
    billDiscountAvailable && thresholdBasePaise >= billDiscountMinPaise

  // Step 3: work out which rule discounts apply.
  //
  // The bill discount does not stack with them - that is the one no-stacking
  // rule in the spec. Benefits DO stack with rules, because an allowance is
  // not a discount.
  const removed = new Set(input.removedRuleIds)
  const applied: AppliedDiscount[] = []
  const declined: AppliedDiscount[] = []

  /**
   * What a percentage can still bite into, after benefits.
   *
   * Lines already carrying their own service discount are OUT of this base, so
   * an off-peak percentage is never even computed against them.
   */
  const discountableAfterBenefitPaise = lines
    .filter((l) => l.discountable)
    .reduce((sum, l) => sum + remainingOn(l), 0)

  /*
   * Rule discounts are skipped when a membership benefit is taking the bill.
   * Off-peak stacked on top of a member's twenty percent is two discounts, and
   * the one no-stacking rule in the spec says a bill carries one.
   */
  if (!billDiscountApplies && !percentPlan) {
    for (const rule of input.activeRules) {
      const entry: AppliedDiscount = {
        ruleId: rule.id,
        name: rule.name,
        type: rule.type,
        percentOff: rule.percentOff,
        amount: fromPaise(percentOf(discountableAfterBenefitPaise, rule.percentOff)),
        removable: true,
      }
      if (removed.has(rule.id)) declined.push(entry)
      else applied.push(entry)
    }
  }

  // Additive, capped at 100% so a misconfigured pair of rules can never
  // produce a negative bill.
  const totalPercent = Math.min(
    applied.reduce((sum, d) => sum + Number(d.percentOff), 0),
    100,
  )
  let totalDiscountPaise = percentOf(
    discountableAfterBenefitPaise,
    totalPercent.toFixed(2),
  )

  if (billDiscountApplies && m) {
    // Never more than what is actually left to discount.
    const capped = Math.min(billDiscountAmountPaise, discountableAfterBenefitPaise)
    totalDiscountPaise = capped
    applied.push({
      ruleId: null,
      name: `${m.planName} Member Benefit`,
      type: 'membership',
      percentOff: '0.00',
      amount: fromPaise(capped),
      removable: false,
    })
  }

  /*
   * The percentage plan, taken on what remains AFTER any allowance.
   *
   * Applied to the same `discountableAfterBenefitPaise` base as a rule
   * discount, so a service already covered by an allowance is not discounted
   * twice, and a product stays excluded exactly as it is everywhere else.
   *
   * NOT REMOVABLE. It is what the customer bought, not something a
   * receptionist chooses to give, so it does not appear as a switch on the
   * billing screen.
   */
  if (percentPlan && m) {
    totalDiscountPaise = percentOf(
      discountableAfterBenefitPaise,
      Math.min(membershipPercent, 100).toFixed(2),
    )
    applied.push({
      ruleId: null,
      name: `${m.planName} Member Discount`,
      type: 'membership',
      percentOff: Number(m.discountPercent).toFixed(2),
      amount: fromPaise(totalDiscountPaise),
      removable: false,
    })
  }

  // Step 4: spread the discount across discountable lines, proportionally to
  // what each has LEFT after its benefit. Allocating (rather than
  // percentage-ing each line) keeps the line totals summing exactly to the
  // invoice total.
  const discountableIdx = lines
    .map((l, i) => (l.discountable && remainingOn(l) > 0 ? i : -1))
    .filter((i) => i >= 0)

  if (discountableIdx.length > 0 && totalDiscountPaise > 0) {
    const shares = allocate(
      totalDiscountPaise,
      discountableIdx.map((i) => remainingOn(lines[i]!)),
    )
    discountableIdx.forEach((lineIdx, k) => {
      lines[lineIdx]!.discountPaise = shares[k]!
    })
  }

  // Step 5: line totals and commission.
  const priced: PricedLine[] = lines.map((l) => {
    // Both kinds of discount, and by construction never both on one line.
    const lineDiscountPaise = l.discountPaise + l.serviceDiscountPaise
    const lineTotal = l.grossPaise - l.benefitPaise - lineDiscountPaise

    /**
     * COMMISSION IS TAKEN BEFORE THE MEMBERSHIP ALLOWANCE, NOT AFTER.
     *
     * A discount is money the salon chose to give away, so commission follows
     * it down. A membership allowance is not - the customer already paid for
     * that benefit when they bought the plan, and the stylist did the same
     * work either way. Paying commission on the post-benefit line meant a
     * member's free haircut earned the barber nothing, which is the fastest
     * way to have staff quietly stop offering memberships.
     *
     * So the base is gross minus discount, with the benefit added back.
     * Frozen onto the invoice line at billing time, as always.
     */
    const commissionBase = l.grossPaise - lineDiscountPaise
    const rate =
      l.type === 'service' && l.staffId ? input.commissionRates[l.staffId] : undefined
    const commission = rate ? percentOf(commissionBase, rate) : 0

    return {
      type: l.type,
      serviceId: l.serviceId,
      productId: l.productId,
      comboId: l.comboId,
      membershipPlanId: l.membershipPlanId,
      name: l.name,
      staffId: l.staffId,
      quantity: l.quantity,
      unitPrice: fromPaise(l.unitPaise),
      benefitKind: l.benefitKind,
      benefitAmount: fromPaise(l.benefitPaise),
      discountAmount: fromPaise(lineDiscountPaise),
      lineTotal: fromPaise(lineTotal),
      gstRate: l.gstRate,
      commissionAmount: fromPaise(commission),
      // Rides alongside. Deliberately absent from lineTotal above and from
      // `commissionBase` - see rule 10.
      tipAmount: fromPaise(l.tipPaise),
    }
  })

  /*
   * Service offers appear as ONE line on the bill, not one per service.
   *
   * A bill with four discounted services would otherwise carry four near
   * identical rows the customer has to read past, and the per-line amount is
   * already visible against each service. Not removable: it is a price the
   * owner set, not something the receptionist chooses to give.
   */
  if (serviceDiscountPaise > 0) {
    const offers = lines.filter((l) => l.serviceDiscountPaise > 0)
    const percents = [...new Set(offers.map((l) => Number(l.serviceDiscountPercent)))]

    /*
     * The REAL percentage, when every offer on the bill is the same one.
     *
     * It was hard-coded to "0.00" and the bill read "Advance Hairset offer
     * (0.00%)" beside a real deduction - a figure that contradicts itself on
     * the customer's own receipt. Two services discounted at different rates
     * have no single percentage, so that case reports 0 and the screens omit
     * the parenthetical rather than print a wrong one.
     */
    applied.push({
      ruleId: null,
      name: offers.length === 1 ? `${offers[0]!.name} offer` : 'Service offers',
      type: 'service',
      percentOff: percents.length === 1 ? percents[0]!.toFixed(2) : '0.00',
      amount: fromPaise(serviceDiscountPaise),
      removable: false,
    })
  }

  const tipPaise = lines.reduce((sum, l) => sum + l.tipPaise, 0)
  /** Everything taken off the bill: the rule/membership share plus offers. */
  const allDiscountPaise = totalDiscountPaise + serviceDiscountPaise
  const totalPaise = subtotalPaise - benefitPaise - allDiscountPaise

  return {
    subtotal: fromPaise(subtotalPaise),
    appliedDiscounts: applied,
    removedDiscounts: declined,
    discountAmount: fromPaise(allDiscountPaise),
    benefitTotal: fromPaise(benefitPaise),
    benefitsUsed,
    billDiscount:
      billDiscountAvailable && m
        ? {
            available: true,
            applied: billDiscountApplies,
            amount: m.billDiscountAmount,
            minTotal: m.billDiscountMinTotal,
            shortfall: fromPaise(
              Math.max(billDiscountMinPaise - thresholdBasePaise, 0),
            ),
          }
        : null,
    total: fromPaise(totalPaise),
    tipTotal: fromPaise(tipPaise),
    amountCollected: fromPaise(totalPaise + tipPaise),
    lines: priced,
  }
}
