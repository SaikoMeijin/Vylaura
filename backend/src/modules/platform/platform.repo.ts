import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, or, sql } from 'drizzle-orm'
import { db } from '../../db/client.js'
import {
  appUser, branch, franchise, membershipPlan, platformAdmin, whatsappMessage,
} from '../../db/schema/index.js'
import { DEFAULT_MONTHLY_MARKETING_CAP } from '../../db/schema/core.js'
import { MEMBERSHIP_PLANS } from '../../db/seed-menu.js'

/**
 * Provisioning and oversight for Vylaura's own staff.
 *
 * THE RULE FOR THIS FILE: it may count a salon's data. It may not read it.
 *
 * Every query below returns totals, names of things Vylaura itself created, or
 * configuration. None returns a customer, an invoice line, a phone number or a
 * revenue figure. That line is what keeps the Data Processing Addendum true -
 * clients are told Vylaura processes their data only on their instructions, and
 * a support screen that browsed customer lists would make that a false
 * statement in a signed document.
 *
 * If a future screen needs a salon's actual data, it belongs behind that
 * salon's own login, not here.
 */

// ------------------------------------------------------------ platform admins

export async function findPlatformAdminByEmail(email: string) {
  const rows = await db
    .select()
    .from(platformAdmin)
    .where(eq(platformAdmin.email, email.toLowerCase()))
    .limit(1)
  return rows[0] ?? null
}

export async function linkPlatformAdminUid(id: string, supabaseUid: string) {
  await db
    .update(platformAdmin)
    .set({ supabaseUid, updatedAt: new Date() })
    .where(eq(platformAdmin.id, id))
}

/** Never throws: a "last seen" write must not be able to fail a request. */
export async function touchPlatformAdmin(id: string) {
  try {
    await db
      .update(platformAdmin)
      .set({ lastSeenAt: new Date() })
      .where(eq(platformAdmin.id, id))
  } catch {
    // Ignored on purpose.
  }
}

export async function listPlatformAdmins() {
  return db
    .select({
      id: platformAdmin.id,
      email: platformAdmin.email,
      name: platformAdmin.name,
      isActive: platformAdmin.isActive,
      lastSeenAt: platformAdmin.lastSeenAt,
      /** False means invited but never signed in. */
      hasSignedIn: sql<boolean>`${platformAdmin.supabaseUid} is not null`,
      createdAt: platformAdmin.createdAt,
    })
    .from(platformAdmin)
    .orderBy(asc(platformAdmin.email))
}

export async function createPlatformAdmin(input: { email: string; name: string }) {
  const [row] = await db
    .insert(platformAdmin)
    .values({ email: input.email.toLowerCase(), name: input.name })
    .returning()
  return row!
}

export async function setPlatformAdminActive(id: string, isActive: boolean) {
  const [row] = await db
    .update(platformAdmin)
    .set({ isActive, updatedAt: new Date() })
    .where(eq(platformAdmin.id, id))
    .returning()
  return row ?? null
}

export async function countActivePlatformAdmins() {
  const rows = await db
    .select({ n: count() })
    .from(platformAdmin)
    .where(eq(platformAdmin.isActive, true))
  return Number(rows[0]?.n ?? 0)
}

// ----------------------------------------------------------------- franchises

/**
 * Every franchise, with COUNTS ONLY.
 *
 * Enough to see that a salon is set up and being used - how many branches, how
 * many people, whether they have a catalogue, when they last raised a bill -
 * and nothing about who their customers are or what they earn.
 *
 * `lastInvoiceAt` is the single most useful column here: a franchise that has
 * not billed in a fortnight has either stopped using the product or has a
 * problem nobody has reported.
 */
/**
 * The two health buckets, defined once because the list filters on them, the
 * header counts them, and the two must agree or the number on a chip stops
 * matching the rows behind it.
 *
 * ONBOARDING means no catalogue, which means no bill can be raised at all. It
 * is the difference between a salon that is failing and one that was never
 * finished, and they need opposite responses.
 *
 * QUIET means set up and then stopped: a fortnight without a bill, which for a
 * salon is not a slow patch, it is a salon that has gone back to its old
 * system or has a problem nobody reported.
 */
const noMenu = sql`(
  select count(*) from service sv
   where sv.franchise_id = "franchise"."id" and sv.deleted_at is null
) = 0`

const goneQuiet = sql`(
  not ${noMenu}
  and coalesce(
    (select max(i.created_at) from invoice i where i.franchise_id = "franchise"."id"),
    'epoch'::timestamptz
  ) < now() - interval '14 days'
)`

export type FranchiseFilters = {
  page: number
  pageSize: number
  /** Name, GSTIN, phone, a branch name or code, or an owner's email. */
  q?: string
  status?: 'active' | 'suspended' | 'onboarding' | 'quiet'
  sort?: 'name' | 'activity' | 'newest'
}

/**
 * Every salon on the platform, searchable and paged.
 *
 * SEARCH REACHES BRANCH CODES AND OWNER EMAILS ON PURPOSE. An administrator
 * almost never starts from the salon's registered name: they start from what is
 * in front of them, which is an invoice number prefix or the address a person
 * emailed from. Matching only the franchise name means knowing the answer
 * before you can ask the question.
 *
 * It stays inside the rule for this file. A branch code and an owner's login
 * are things Vylaura itself created during provisioning, not a salon's own
 * records. Nothing here searches, returns or orders by a customer or a bill.
 */
export async function listFranchises(filters: FranchiseFilters) {
  const term = filters.q?.trim()
  const like = term ? `%${term}%` : ''

  const where = and(
    isNull(franchise.deletedAt),
    term
      ? or(
          ilike(franchise.name, like),
          ilike(franchise.gstin, like),
          ilike(franchise.phone, like),
          sql`exists (
            select 1 from branch b
             where b.franchise_id = "franchise"."id" and b.deleted_at is null
               and (b.name ilike ${like} or b.code ilike ${like})
          )`,
          sql`exists (
            select 1 from app_user u
             where u.franchise_id = "franchise"."id" and u.email ilike ${like}
          )`,
        )
      : undefined,
    filters.status === 'suspended' ? sql`${franchise.suspendedAt} is not null` : undefined,
    filters.status === 'active' ? isNull(franchise.suspendedAt) : undefined,
    filters.status === 'onboarding' ? noMenu : undefined,
    // A suspended salon is not "quiet", it is switched off. Listing it there
    // would send somebody chasing a salon Vylaura itself stopped.
    filters.status === 'quiet'
      ? and(isNull(franchise.suspendedAt), goneQuiet)
      : undefined,
  )

  const order =
    filters.sort === 'activity'
      ? [desc(sql`(select max(i.created_at) from invoice i where i.franchise_id = "franchise"."id")`)]
      : filters.sort === 'newest'
        ? [desc(franchise.createdAt)]
        : [asc(franchise.name)]

  const [rows, totalRow] = await Promise.all([
    db
      .select({
        id: franchise.id,
        name: franchise.name,
        gstin: franchise.gstin,
        phone: franchise.phone,
        createdAt: franchise.createdAt,
        suspendedAt: franchise.suspendedAt,
        suspendedReason: franchise.suspendedReason,
        branches: sql<number>`(
          select count(*)::int from branch b
           where b.franchise_id = "franchise"."id" and b.deleted_at is null
        )`,
        users: sql<number>`(
          select count(*)::int from app_user u
           where u.franchise_id = "franchise"."id" and u.is_active = true
        )`,
        staff: sql<number>`(
          select count(*)::int from staff s
           where s.franchise_id = "franchise"."id" and s.deleted_at is null
        )`,
        services: sql<number>`(
          select count(*)::int from service sv
           where sv.franchise_id = "franchise"."id" and sv.deleted_at is null
        )`,
        customers: sql<number>`(
          select count(*)::int from customer c
           where c.franchise_id = "franchise"."id" and c.deleted_at is null
        )`,
        /** Health at a glance. Nothing about the bill itself. */
        lastInvoiceAt: sql<string | null>`(
          select max(i.created_at) from invoice i
           where i.franchise_id = "franchise"."id"
        )`,
      })
      .from(franchise)
      .where(where)
      .orderBy(...order, asc(franchise.name))
      .limit(filters.pageSize)
      .offset((filters.page - 1) * filters.pageSize),
    db.select({ n: count() }).from(franchise).where(where),
  ])

  return { rows, total: Number(totalRow[0]?.n ?? 0) }
}

export async function findFranchise(id: string) {
  const rows = await db
    .select()
    .from(franchise)
    .where(and(eq(franchise.id, id), isNull(franchise.deletedAt)))
    .limit(1)
  return rows[0] ?? null
}

export async function updateFranchise(id: string, patch: {
  name?: string
  gstin?: string | null
  address?: string | null
  phone?: string | null
}) {
  const [row] = await db
    .update(franchise)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(franchise.id, id), isNull(franchise.deletedAt)))
    .returning()
  return row ?? null
}

/**
 * Suspends or restores a franchise.
 *
 * `authenticate` refuses every user of a suspended franchise, so access stops
 * at their next request and returns the moment it is lifted. Nothing is
 * deleted: a billing dispute is not a reason to destroy a salon's records, and
 * those records are theirs rather than ours.
 */
export async function setFranchiseSuspended(
  id: string,
  suspended: boolean,
  reason: string | null,
  now = new Date(),
) {
  const [row] = await db
    .update(franchise)
    .set({
      suspendedAt: suspended ? now : null,
      suspendedReason: suspended ? reason : null,
      updatedAt: now,
    })
    .where(and(eq(franchise.id, id), isNull(franchise.deletedAt)))
    .returning()
  return row ?? null
}

/** The Super Owners of one franchise, so a platform admin can see who runs it. */
export async function franchiseOwners(franchiseId: string) {
  return db
    .select({
      id: appUser.id,
      name: appUser.name,
      email: appUser.email,
      role: appUser.role,
      isActive: appUser.isActive,
      hasSignedIn: sql<boolean>`${appUser.supabaseUid} is not null`,
    })
    .from(appUser)
    .where(and(
      eq(appUser.franchiseId, franchiseId),
      eq(appUser.role, 'super_owner'),
    ))
    .orderBy(asc(appUser.email))
}

/** Branch names and codes for one franchise. Configuration, not data. */
export async function franchiseBranches(franchiseId: string) {
  return db
    .select({
      id: branch.id,
      code: branch.code,
      name: branch.name,
      isArchived: sql<boolean>`${branch.deletedAt} is not null`,
    })
    .from(branch)
    .where(eq(branch.franchiseId, franchiseId))
    .orderBy(asc(branch.code))
}

/** A single number for the dashboard header. Counts across the whole platform. */
export async function platformTotals() {
  const [rows] = await db
    .select({
      franchises: sql<number>`(select count(*)::int from franchise where deleted_at is null)`,
      suspended: sql<number>`(select count(*)::int from franchise where deleted_at is null and suspended_at is not null)`,
      branches: sql<number>`(select count(*)::int from branch where deleted_at is null)`,
      users: sql<number>`(select count(*)::int from app_user where is_active = true)`,
      /*
       * The two numbers worth acting on, counted with the SAME expressions the
       * list filters by. Written twice they drift, and a chip saying 3 that
       * opens 5 rows is worse than no chip.
       */
      onboarding: sql<number>`(
        select count(*)::int from franchise
         where deleted_at is null and ${noMenu}
      )`,
      quiet: sql<number>`(
        select count(*)::int from franchise
         where deleted_at is null and suspended_at is null and ${goneQuiet}
      )`,
    })
    .from(sql`(select 1) as one`)

  return {
    franchises: Number(rows?.franchises ?? 0),
    suspended: Number(rows?.suspended ?? 0),
    branches: Number(rows?.branches ?? 0),
    users: Number(rows?.users ?? 0),
    onboarding: Number(rows?.onboarding ?? 0),
    quiet: Number(rows?.quiet ?? 0),
  }
}

// --------------------------------------------------------------- provisioning

/** Does this email already hold a salon account anywhere on the platform? */
export async function emailInUse(email: string) {
  const rows = await db
    .select({ id: appUser.id })
    .from(appUser)
    .where(eq(appUser.email, email.toLowerCase()))
    .limit(1)
  return rows.length > 0
}

/**
 * Creates a whole salon IN ONE TRANSACTION.
 *
 * A franchise with no Super Owner is unreachable - nobody can sign in to it and
 * only a platform admin could even see it - and a franchise with no branch
 * cannot raise a bill. Half a salon is not a usable outcome, so either all of
 * it lands or none of it does.
 *
 * No services and no staff: those are the salon's own. Seeding somebody else's
 * price list would be worse than an empty catalogue, because a wrong price that
 * looks deliberate gets charged to a real customer.
 */
export async function insertFranchise(input: {
  franchiseName: string
  gstin: string | null
  address: string | null
  phone: string | null
  branch: { code: string; name: string; address: string | null; phone: string | null }
  owner: { name: string; email: string; phone: string | null }
  settings: unknown
}) {
  return db.transaction(async (tx) => {
    const [f] = await tx.insert(franchise).values({
      name: input.franchiseName,
      gstin: input.gstin,
      address: input.address,
      phone: input.phone,
    }).returning()

    const [b] = await tx.insert(branch).values({
      franchiseId: f!.id,
      code: input.branch.code,
      name: input.branch.name,
      address: input.branch.address,
      phone: input.branch.phone,
      settings: input.settings as never,
    }).returning()

    /*
     * branchId is NULL for a Super Owner: they span the whole franchise rather
     * than sitting in one branch, which is what resolveBranchScope keys off.
     */
    const [owner] = await tx.insert(appUser).values({
      franchiseId: f!.id,
      branchId: null,
      email: input.owner.email,
      name: input.owner.name,
      phone: input.owner.phone,
      role: 'super_owner',
      isActive: true,
    }).returning()

    /*
     * The three standard tiers as a starting point. The owner can rename them,
     * reprice them, change the benefits or withdraw one. Shipping none would
     * leave the memberships screen broken on day one for no gain.
     */
    await tx.insert(membershipPlan).values(
      MEMBERSHIP_PLANS.map((plan) => ({
        franchiseId: f!.id,
        tier: plan.tier,
        name: plan.name,
        price: plan.price,
        durationDays: plan.durationDays,
        freeHaircuts: plan.freeHaircuts,
        standardPicks: plan.standardPicks,
        premiumPicks: plan.premiumPicks,
        billDiscountAmount: plan.billDiscountAmount,
        billDiscountMinTotal: plan.billDiscountMinTotal,
        isMostPopular: plan.isMostPopular,
      })),
    )

    return {
      franchise: f!,
      branch: b!,
      owner: { id: owner!.id, email: owner!.email, name: owner!.name },
      membershipPlans: MEMBERSHIP_PLANS.length,
    }
  })
}

/** An additional Super Owner for an existing franchise. */
export async function insertSuperOwner(franchiseId: string, input: {
  name: string
  email: string
}) {
  const [row] = await db.insert(appUser).values({
    franchiseId,
    branchId: null,
    email: input.email,
    name: input.name,
    role: 'super_owner',
    isActive: true,
  }).returning()
  return { id: row!.id, email: row!.email, name: row!.name }
}

/**
 * Edits a branch's particulars on a salon's behalf.
 *
 * Configuration, not data - a name, an address, a phone number. An Owner can
 * already change all of this themselves; this exists for when they ask Vylaura
 * to do it, which at ten salons happens more often than they log in.
 *
 * THE CODE IS NOT EDITABLE, by anybody. It is the invoice-number prefix, and
 * every bill that branch has ever raised carries it.
 */
export async function updateBranchDetails(franchiseId: string, branchId: string, patch: {
  name?: string
  address?: string | null
  phone?: string | null
}) {
  const [row] = await db
    .update(branch)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(
      eq(branch.id, branchId),
      eq(branch.franchiseId, franchiseId),
      isNull(branch.deletedAt),
    ))
    .returning({
      id: branch.id,
      code: branch.code,
      name: branch.name,
      address: branch.address,
      phone: branch.phone,
    })
  return row ?? null
}


// ------------------------------------------------ WhatsApp marketing quota

/**
 * Each branch's marketing quota alongside what it has actually used this month.
 *
 * THE TWO ARE ONLY MEANINGFUL TOGETHER. "Raise it to 2000" is a different
 * decision for a branch that used 40 of its 300 than for one that hit the
 * ceiling on the 8th and has been unable to send since, and an administrator
 * looking at a bare number cannot tell those apart.
 *
 * Consistent with the rule at the top of this file: this counts messages
 * Vylaura itself sent and bills for. It reads nothing belonging to the salon.
 *
 * Two queries rather than a filtered outer join, because the count has to
 * exclude failed sends - a message Meta rejected was never billed and must not
 * consume allowance - and folding that into a join makes a branch that sent
 * nothing disappear from the list instead of showing zero.
 */
export async function branchWhatsappQuotas(franchiseId: string, monthStart: Date) {
  const branches = await db
    .select({
      id: branch.id,
      code: branch.code,
      name: branch.name,
      /** COALESCE, because a branch created before the key existed has no entry. */
      quota: sql<number>`coalesce((${branch.settings} ->> 'whatsappMonthlyMarketingCap')::int, ${DEFAULT_MONTHLY_MARKETING_CAP})`,
    })
    .from(branch)
    .where(and(eq(branch.franchiseId, franchiseId), isNull(branch.deletedAt)))
    .orderBy(asc(branch.code))

  if (branches.length === 0) return []

  const used = await db
    .select({ branchId: whatsappMessage.branchId, n: count() })
    .from(whatsappMessage)
    .where(and(
      inArray(whatsappMessage.branchId, branches.map((b) => b.id)),
      eq(whatsappMessage.messageType, 'marketing'),
      gte(whatsappMessage.createdAt, monthStart),
      inArray(whatsappMessage.status, ['queued', 'sent', 'delivered', 'read']),
    ))
    .groupBy(whatsappMessage.branchId)

  const byBranch = new Map(used.map((r) => [r.branchId, Number(r.n)]))

  return branches.map((b) => ({
    ...b,
    quota: Number(b.quota),
    used: byBranch.get(b.id) ?? 0,
  }))
}

/**
 * Sets one branch's quota. Platform administrators only.
 *
 * MERGES into the settings blob rather than replacing it. A replace would wipe
 * the salon's opening hours, goal and logo as a side effect of a billing
 * decision, and nothing on screen would say why they had vanished. The `||`
 * operator does the merge inside Postgres, so a concurrent save of opening
 * hours cannot be lost to a read-modify-write race here.
 *
 * Scoped by franchise AND branch: a mistyped branch id then matches nothing
 * rather than raising a different salon's ceiling.
 */
export async function setBranchWhatsappQuota(
  franchiseId: string,
  branchId: string,
  cap: number,
) {
  const [row] = await db
    .update(branch)
    .set({
      settings: sql`${branch.settings} || ${JSON.stringify({ whatsappMonthlyMarketingCap: cap })}::jsonb`,
      updatedAt: new Date(),
    })
    .where(and(
      eq(branch.id, branchId),
      eq(branch.franchiseId, franchiseId),
      isNull(branch.deletedAt),
    ))
    .returning({
      id: branch.id,
      code: branch.code,
      name: branch.name,
      quota: sql<number>`(${branch.settings} ->> 'whatsappMonthlyMarketingCap')::int`,
    })

  return row ? { ...row, quota: Number(row.quota) } : null
}


// ------------------------------------------------------- editing an owner

/**
 * Is this address already spoken for, anywhere on the platform?
 *
 * GLOBAL, not franchise-scoped. `app_user_email_uq` is a unique index across
 * every salon, so a franchise-scoped check would pass and then the insert would
 * fail on a constraint - with an error naming a person in somebody else's
 * business, which is a cross-tenant leak in an error message.
 */
export async function emailHolder(email: string) {
  const [row] = await db
    .select({ id: appUser.id, franchiseId: appUser.franchiseId })
    .from(appUser)
    .where(eq(appUser.email, email))
    .limit(1)
  return row ?? null
}

/**
 * Changes a Super Owner's name or the address they sign in with.
 *
 * CHANGING THE EMAIL CHANGES WHO CAN SIGN IN. There is no password, so this
 * row's address IS the entire credential: setting it hands access to one Google
 * account and takes it from another.
 *
 * `supabaseUid` MUST be cleared with it, and this is the half that fails
 * silently. The uid was bound to the previous Google account and is verified on
 * every later sign-in; leaving it in place produces a row nobody can use - the
 * new address arrives with a different `sub`, fails the binding check, and is
 * refused as an expired session with no way to recover through the product.
 * Clearing it lets the new account bind on its first sign-in, exactly as an
 * invitation does.
 *
 * Scoped by franchise as well as user id, and to super_owner: this route exists
 * to hand a salon to its real owner, not to edit arbitrary staff from outside
 * the salon.
 */
export async function updateFranchiseOwner(
  franchiseId: string,
  userId: string,
  patch: { email?: string; name?: string },
) {
  const next: { email?: string; name?: string; supabaseUid?: null; updatedAt: Date } = {
    updatedAt: new Date(),
  }
  if (patch.name !== undefined) next.name = patch.name
  if (patch.email !== undefined) {
    next.email = patch.email
    next.supabaseUid = null
  }

  const [row] = await db
    .update(appUser)
    .set(next)
    .where(and(
      eq(appUser.id, userId),
      eq(appUser.franchiseId, franchiseId),
      eq(appUser.role, 'super_owner'),
      isNull(appUser.deletedAt),
    ))
    .returning({
      id: appUser.id,
      name: appUser.name,
      email: appUser.email,
      isActive: appUser.isActive,
    })

  return row ?? null
}
