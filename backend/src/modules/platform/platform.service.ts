import { AppError, isUniqueViolation } from '../../lib/errors.js'
import { normalizePhone } from '../../lib/phone.js'
import * as repo from './platform.repo.js'

/**
 * Opening a new salon on the platform.
 *
 * This is the logic that used to live only in `db/seed.ts` and could therefore
 * only be run by somebody with a terminal and production credentials. Every
 * onboarding meant a hand-written INSERT against the live database, with no
 * audit trail and one mistyped WHERE clause between you and real damage. Doing
 * it through a narrow, authenticated, audited endpoint is safer than that, not
 * riskier.
 *
 * WHAT IT CREATES, and what it deliberately does not:
 *
 *   franchise          the business
 *   branch             its first location, and the invoice-number prefix
 *   app_user           its first Super Owner, by email
 *   membership_plan    the three standard tiers, which they can then edit
 *
 * NO SERVICES AND NO STAFF. Those are the salon's own: they import their menu
 * and add their people. Seeding somebody else's price list would be worse than
 * an empty catalogue, because a wrong price that looks deliberate gets charged.
 */

const DEFAULT_SETTINGS = {
  monthlyRevenueGoal: 600_000,
  lowStockThresholdDefault: 5,
  whatsappMonthlyMarketingCap: 300,
  operatingHours: { open: '06:00', close: '22:00' },
}

export type ProvisionInput = {
  franchiseName: string
  gstin?: string | null
  address?: string | null
  phone?: string | null
  branch: {
    /** Permanent. Becomes the invoice-number prefix. */
    code: string
    name: string
    address?: string | null
    phone?: string | null
  }
  owner: {
    name: string
    /** The Google address they will sign in with. This IS the invitation. */
    email: string
    phone?: string | null
  }
}

export async function provisionFranchise(input: ProvisionInput) {
  const ownerEmail = input.owner.email.trim().toLowerCase()
  await assertNotPlatformAdministrator(ownerEmail)

  /*
   * An email may hold exactly one salon account across the platform, because
   * `authenticate` resolves a signed-in person to a row by email alone. Two
   * rows would make which franchise they land in a matter of query order.
   */
  if (await repo.emailInUse(ownerEmail)) {
    throw new AppError(
      'CONFLICT',
      `${ownerEmail} already has a Vylaura account. Use a different address for this salon's owner.`,
    )
  }

  try {
    return await repo.insertFranchise({
      franchiseName: input.franchiseName.trim(),
      gstin: input.gstin?.trim() || null,
      address: input.address?.trim() || null,
      phone: input.phone ? normalizePhone(input.phone) : null,
      branch: {
        code: input.branch.code.trim().toUpperCase(),
        name: input.branch.name.trim(),
        address: input.branch.address?.trim() || null,
        phone: input.branch.phone ? normalizePhone(input.branch.phone) : null,
      },
      owner: {
        name: input.owner.name.trim(),
        email: ownerEmail,
        phone: input.owner.phone ? normalizePhone(input.owner.phone) : null,
      },
      settings: DEFAULT_SETTINGS,
    })
  } catch (err) {
    // A duplicate code inside a brand new franchise is impossible, so this is
    // the franchise-level uniqueness the database enforces.
    if (isUniqueViolation(err)) {
      throw new AppError('CONFLICT', 'That branch code is already in use.')
    }
    throw err
  }
}

/**
 * VYLAURA'S OWN STAFF ARE NEVER PUT INTO A SALON FROM HERE.
 *
 * The platform area can hand a Google account access to any business: it opens
 * salons with an owner, appoints extra Super Owners, and changes the address
 * an owner signs in with. Each of those would let an administrator give
 * THEMSELVES a salon login, by naming their own address, and from then on read
 * everything the "counts, never contents" boundary exists to keep from them.
 *
 * So an address held by any platform administrator - active or not, since a
 * deactivated one can be reactivated - is refused on all three paths. An
 * administrator who genuinely needs access to a salon gets it the only honest
 * way: that salon's own owner invites them, and it shows on the salon's team
 * list.
 *
 * Not proof against an administrator using some OTHER personal address; that
 * is what the audit entry, now carrying their IP, is for.
 */
export async function assertNotPlatformAdministrator(email: string) {
  if (await repo.findPlatformAdminByEmail(email)) {
    throw new AppError(
      'BUSINESS_RULE',
      "That address belongs to a Vylaura administrator. Vylaura staff only join a salon when the salon's own owner invites them.",
    )
  }
}

/**
 * Appoints an additional Super Owner for an existing franchise.
 *
 * The recovery path for "the owner lost their Google account", which previously
 * required direct database access (Runbook 5.1). Still a deliberate,
 * authenticated, audited act rather than something a salon can do for itself:
 * a Super Owner cannot create another Super Owner, by design.
 */
export async function appointSuperOwner(franchiseId: string, input: {
  name: string
  email: string
}) {
  const f = await repo.findFranchise(franchiseId)
  if (!f) throw new AppError('NOT_FOUND', 'Franchise not found.')

  const email = input.email.trim().toLowerCase()
  await assertNotPlatformAdministrator(email)
  if (await repo.emailInUse(email)) {
    throw new AppError('CONFLICT', `${email} already has a Vylaura account.`)
  }

  return repo.insertSuperOwner(franchiseId, { name: input.name.trim(), email })
}
