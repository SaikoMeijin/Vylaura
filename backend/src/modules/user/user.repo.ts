import { and, asc, eq, isNull, ne } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { appUser, branch, staff } from '../../db/schema/index.js'
import type { Ctx, Role } from '../../lib/context.js'

const scope = (ctx: Ctx) =>
  and(eq(appUser.franchiseId, ctx.franchiseId), isNull(appUser.deletedAt))

export async function list(ctx: Ctx, branchId: string | null) {
  return db
    .select({
      id: appUser.id,
      name: appUser.name,
      email: appUser.email,
      phone: appUser.phone,
      role: appUser.role,
      branchId: appUser.branchId,
      branchName: branch.name,
      branchCode: branch.code,
      isActive: appUser.isActive,
      /** Null until their first successful Google sign-in. */
      hasSignedIn: appUser.supabaseUid,
      createdAt: appUser.createdAt,
    })
    .from(appUser)
    .leftJoin(branch, eq(branch.id, appUser.branchId))
    .where(and(
      scope(ctx),
      branchId ? eq(appUser.branchId, branchId) : undefined,
      // The Super Owner account is managed outside the API.
      ne(appUser.role, 'super_owner'),
    ))
    .orderBy(asc(appUser.role), asc(appUser.name))
}

export async function findById(ctx: Ctx, id: string) {
  const rows = await db.select().from(appUser)
    .where(and(scope(ctx), eq(appUser.id, id))).limit(1)
  return rows[0] ?? null
}

export async function findByEmail(ctx: Ctx, email: string) {
  const rows = await db.select().from(appUser)
    .where(and(scope(ctx), eq(appUser.email, email))).limit(1)
  return rows[0] ?? null
}

/**
 * Whoever holds this email, ANYWHERE ON THE PLATFORM.
 *
 * DELIBERATELY UNSCOPED, and the only function here that is. `app_user_email_uq`
 * spans every franchise because the email IS the login and `authenticate` looks
 * it up with no tenant to scope by. A franchise-scoped check therefore passes
 * for an address held by another salon and then hits a raw unique violation,
 * which reaches the user as an unexplained failure.
 *
 * It returns the franchise so the caller can decide how much to say. Naming the
 * holder is helpful inside your own salon and a cross-tenant leak outside it.
 *
 * Soft-deleted rows still count: revoking somebody does not release their
 * address, because their invoices still point at that row.
 */
export async function findByEmailAnywhere(email: string) {
  const rows = await db
    .select({
      id: appUser.id,
      name: appUser.name,
      franchiseId: appUser.franchiseId,
      isActive: appUser.isActive,
      deletedAt: appUser.deletedAt,
    })
    .from(appUser)
    .where(eq(appUser.email, email))
    .limit(1)
  return rows[0] ?? null
}

export async function create(ctx: Ctx, input: {
  name: string
  email: string
  phone: string | null
  role: Role
  branchId: string | null
  /** Also create a staff row, so this person can be picked on a bill. */
  alsoPerformsServices: boolean
  commissionRate?: string
}) {
  return db.transaction(async (tx) => {
    const [user] = await tx.insert(appUser).values({
      franchiseId: ctx.franchiseId,
      branchId: input.branchId,
      role: input.role,
      name: input.name,
      email: input.email,
      phone: input.phone,
    }).returning()

    // A receptionist who also cuts hair needs BOTH rows - this is exactly the
    // case the single-table design could not express.
    if (input.alsoPerformsServices && input.branchId) {
      await tx.insert(staff).values({
        franchiseId: ctx.franchiseId,
        branchId: input.branchId,
        userId: user!.id,
        name: input.name,
        phone: input.phone,
        commissionRate: input.commissionRate ?? '5.00',
      })
    }

    return user!
  })
}

export async function update(ctx: Ctx, id: string, patch: Record<string, unknown>) {
  const [row] = await db.update(appUser)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(scope(ctx), eq(appUser.id, id)))
    .returning()
  return row ?? null
}

/**
 * Soft delete, and deactivate their staff row too - otherwise a departed
 * employee stays selectable on the billing screen.
 */
export async function deactivate(ctx: Ctx, id: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx.update(appUser)
      .set({ deletedAt: new Date(), isActive: false })
      .where(and(scope(ctx), eq(appUser.id, id)))
      .returning()

    if (row) {
      await tx.update(staff)
        .set({ isActive: false, updatedAt: new Date() })
        .where(eq(staff.userId, id))
    }

    return row ?? null
  })
}

/** Name and code for a branch, so a create response matches the list shape. */
export async function branchLabel(ctx: Ctx, branchId: string) {
  const rows = await db
    .select({ name: branch.name, code: branch.code })
    .from(branch)
    .where(and(eq(branch.id, branchId), eq(branch.franchiseId, ctx.franchiseId)))
    .limit(1)
  return rows[0] ?? null
}

export async function branchExists(ctx: Ctx, branchId: string) {
  const rows = await db.select({ id: branch.id }).from(branch)
    .where(and(
      eq(branch.id, branchId),
      eq(branch.franchiseId, ctx.franchiseId),
      isNull(branch.deletedAt),
    ))
    .limit(1)
  return rows.length > 0
}
