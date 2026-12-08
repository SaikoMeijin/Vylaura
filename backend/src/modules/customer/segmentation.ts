/**
 * Customer segmentation.
 *
 * Two INDEPENDENT fields, not one bucket:
 *
 *   category  new | regular   - how often they come
 *   isActive  true | false    - have they been in recently
 *
 * That separation is the point: someone can be a Regular who has since lapsed,
 * and collapsing the two would lose the fact that they were ever worth having.
 *
 * VIP IS GONE, everywhere. It used to mean "10+ visits, or holds a
 * membership", which says nothing a screen cannot say better: value is
 * expressed by the MEMBERSHIP TIER a customer holds, and that is what every
 * customer surface shows. The `vip` value survives in the database enum only
 * because dropping a Postgres enum member means recreating the type - nothing
 * assigns it, nothing filters on it, and the repo layer maps any legacy row to
 * 'regular' on the way out.
 */

export const INACTIVE_AFTER_MONTHS = 3
export const REGULAR_WINDOW_MONTHS = 3
export const REGULAR_MIN_VISITS = 2

export type SegmentationInput = {
  totalVisits: number
  /** Visits inside the last REGULAR_WINDOW_MONTHS. This is what decides Regular. */
  recentVisits: number
  lastVisitAt: Date | null
  /**
   * No longer affects the category - membership standing is its own axis and
   * is shown as the tier. Kept on the input so callers do not have to change.
   */
  hasActiveMembership: boolean
}

export type CustomerCategory = 'new' | 'regular'

export type Segmentation = {
  category: CustomerCategory
  isActive: boolean
}

function monthsAgo(from: Date, months: number): Date {
  const d = new Date(from)
  d.setMonth(d.getMonth() - months)
  return d
}

export function segment(input: SegmentationInput, now = new Date()): Segmentation {
  // Regular means they keep coming back: at least two visits inside the last
  // three months. Everyone else is New until they do.
  const category: Segmentation['category'] =
    input.recentVisits >= REGULAR_MIN_VISITS ? 'regular' : 'new'

  // Never visited: newly registered, treat as active - they have not lapsed,
  // they simply have not been in yet.
  const isActive = input.lastVisitAt === null
    ? true
    : input.lastVisitAt >= monthsAgo(now, INACTIVE_AFTER_MONTHS)

  return { category, isActive }
}

/** The cutoff the nightly re-categorisation job and the list filters share. */
export function inactiveCutoff(now = new Date()): Date {
  return monthsAgo(now, INACTIVE_AFTER_MONTHS)
}

export function regularWindowStart(now = new Date()): Date {
  return monthsAgo(now, REGULAR_WINDOW_MONTHS)
}
