import type { Ctx } from '../../lib/context.js'
import { AppError } from '../../lib/errors.js'
import { normalizePhone } from '../../lib/phone.js'
import { startOfMonth, startOfNextMonth } from '../../lib/period.js'
import * as repo from './customer.repo.js'
import { segment, type CustomerCategory } from './segmentation.js'
import type { CreateCustomerInput, ListCustomersQuery, UpdateCustomerInput } from './customer.schema.js'

/**
 * The database row still carries the retired 'vip' enum member, so anything
 * written before it was withdrawn can arrive here. It never leaves the API:
 * shape() maps it to 'regular', which is what it always meant in practice, and
 * the nightly re-categorisation rewrites the row itself.
 */
function shape(row: {
  id: string; name: string; phone: string; gender: 'male' | 'female'
  category: 'new' | 'regular' | 'vip'; isActive: boolean
  totalVisits: number; totalSpent: string; lastVisitAt: Date | null
  membershipId?: string | null
  membershipTier?: 'silver' | 'gold' | 'royal' | null
  membershipEndDate?: string | null
  isPastMember?: boolean | null
  marketingOptInAt?: Date | null
  marketingOptOutAt?: Date | null
  /** Absent on the shapes that do not compute it - the lookup, and a create. */
  tipsGiven?: string | null
}) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    gender: row.gender,
    category: (row.category === 'vip' ? 'regular' : row.category) as CustomerCategory,
    isActive: row.isActive,
    totalVisits: row.totalVisits,
    totalSpent: row.totalSpent,
    lastVisitAt: row.lastVisitAt,
    /**
     * Whether a campaign may reach this person, in one word.
     *
     * The billing screen needs it at the moment the receptionist is stood in
     * front of them, because that is the only moment consent can actually be
     * asked for. Derived rather than stored, so it cannot disagree with the
     * filter the campaign audience applies.
     */
    marketingStatus: repo.marketingStatus({
      marketingOptInAt: row.marketingOptInAt ?? null,
      marketingOptOutAt: row.marketingOptOutAt ?? null,
    }),
    hasMembership: Boolean(row.membershipId),
    /**
     * WHICH tier, not just "a member". The tier is what a receptionist needs
     * at a glance - a Royal walking in carries different benefits from a
     * Silver, and "Member" tells them nothing they can act on.
     */
    membershipTier: row.membershipTier ?? null,
    membershipEndsOn: row.membershipEndDate ?? null,
    /** Had one and let it lapse. The renewal conversation. */
    isPastMember: Boolean(row.isPastMember),
    /**
     * What this customer has tipped, all time.
     *
     * Kept apart from totalSpent, which is what they paid the SALON. Adding a
     * tip into it would overstate every customer-value figure with money that
     * went to a stylist's pocket.
     */
    tipsGiven: row.tipsGiven ?? '0.00',
  }
}

export async function list(ctx: Ctx, query: ListCustomersQuery) {
  const { rows, total } = await repo.list(ctx, query)
  return { rows: rows.map(shape), total }
}

export type CustomerRow = ReturnType<typeof shape>

/**
 * NOTE the two different meanings of "new":
 *   `new`          - customers whose CATEGORY is new (one visit ever)
 *   `newThisMonth` - customers ACQUIRED this month
 * The Customers page has a "New This Month" card; binding it to the category
 * count would put a plausible, confidently wrong number on screen.
 */
export async function stats(ctx: Ctx, now = new Date()) {
  const [base, newThisMonth] = await Promise.all([
    repo.stats(ctx),
    repo.countCreatedBetween(ctx, startOfMonth(now), startOfNextMonth(now)),
  ])
  return { ...base, newThisMonth }
}

/**
 * The billing screen's search. A 404 here is not an error condition - it is
 * what triggers the inline quick-add form, so the receptionist never leaves
 * the bill to create a customer.
 */
export async function lookup(ctx: Ctx, rawPhone: string) {
  const phone = normalizePhone(rawPhone)
  const found = await repo.findByPhone(ctx, phone)
  if (!found) {
    throw new AppError('NOT_FOUND', 'No customer with that number.', { phone })
  }
  const membership = await repo.activeMembership(ctx, found.id)
  return { ...shape({ ...found, membershipId: membership?.id ?? null }), membership }
}

export async function getById(ctx: Ctx, id: string) {
  const found = await repo.findById(ctx, id)
  if (!found) throw new AppError('NOT_FOUND', 'Customer not found.')

  const [membership, visits, tipsGiven] = await Promise.all([
    repo.activeMembership(ctx, id),
    repo.visitHistory(ctx, id),
    repo.tipsGiven(ctx, id),
  ])

  return {
    ...shape({ ...found, membershipId: membership?.id ?? null, tipsGiven }),
    membership,
    visits,
  }
}

export async function create(ctx: Ctx, input: CreateCustomerInput) {
  const phone = normalizePhone(input.phone)

  // Franchise-level uniqueness. Returning the existing customer lets the UI
  // offer "use this customer instead" rather than dead-ending the receptionist.
  const existing = await repo.findByPhone(ctx, phone)
  if (existing) {
    throw new AppError(
      'CONFLICT',
      `${existing.name} is already registered with that number.`,
      { customer: shape(existing) },
    )
  }

  return shape(await repo.create(ctx, { ...input, phone }))
}

export async function update(ctx: Ctx, id: string, patch: UpdateCustomerInput) {
  const next = { ...patch }

  if (patch.phone !== undefined) {
    next.phone = normalizePhone(patch.phone)
    const clash = await repo.findByPhone(ctx, next.phone)
    if (clash && clash.id !== id) {
      throw new AppError(
        'CONFLICT',
        `${clash.name} already uses that number.`,
        { customer: shape(clash) },
      )
    }
  }

  const updated = await repo.update(ctx, id, next as UpdateCustomerInput)
  if (!updated) throw new AppError('NOT_FOUND', 'Customer not found.')
  return shape(updated)
}

/**
 * Recomputes one customer's segment. Called after billing, and in bulk by the
 * nightly re-categorisation job.
 */
export async function resegment(ctx: Ctx, customerId: string, now = new Date()) {
  const found = await repo.findById(ctx, customerId)
  if (!found) throw new AppError('NOT_FOUND', 'Customer not found.')

  const [recentVisits, membership] = await Promise.all([
    repo.recentVisitCount(ctx, customerId, now),
    repo.activeMembership(ctx, customerId),
  ])

  const next = segment({
    totalVisits: found.totalVisits,
    recentVisits,
    lastVisitAt: found.lastVisitAt,
    hasActiveMembership: Boolean(membership),
  }, now)

  if (next.category === found.category && next.isActive === found.isActive) {
    return shape(found)
  }

  const updated = await repo.updateSegment(ctx, customerId, next)
  return shape(updated ?? found)
}

/**
 * DATA PRINCIPAL RIGHTS.
 *
 * These three exist because a person can ask a business what it holds about
 * them, ask for it to be put right, and ask for it to be erased.
 *
 * ALL THREE ARE STAFF-OPERATED, AND THAT IS A DESIGN DECISION, NOT AN
 * OVERSIGHT. Customers have no login here - the whole auth model is invite-only
 * staff accounts against Google - so a self-service portal would mean building
 * a second, customer-facing authentication system holding credentials for
 * thousands of people who currently give this business nothing but a phone
 * number. That is a far larger attack surface than the thing it would serve.
 *
 * The consequence is that identity verification happens off-system, by a human,
 * before any of these is called. That boundary is documented rather than
 * pretended away: see docs/runbooks.md, Runbook 3.
 *
 * Correction already exists as `update()` above and needs nothing new.
 */

/** Everything held about one person, for an access request. */
export async function exportForSubject(ctx: Ctx, id: string) {
  const data = await repo.exportForSubject(ctx, id)
  if (!data) throw new AppError('NOT_FOUND', 'Customer not found', 404)
  return data
}

/**
 * Records or withdraws consent to marketing.
 *
 * Marketing is the only processing in this system that rests on consent, so
 * this is what consent concretely means here. `audienceFor()` requires an
 * opt-in and honours an opt-out unconditionally, including against a
 * hand-picked audience.
 */
export async function setMarketingConsent(
  ctx: Ctx,
  id: string,
  status: 'opted_in' | 'opted_out',
  source: string,
) {
  const row = await repo.setMarketingConsent(ctx, id, status, source)
  if (!row) throw new AppError('NOT_FOUND', 'Customer not found', 404)
  return {
    id: row.id,
    marketingStatus: repo.marketingStatus(row),
    marketingOptInAt: row.marketingOptInAt,
    marketingOptOutAt: row.marketingOptOutAt,
  }
}
