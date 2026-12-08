import { and, eq, isNull } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { appUser, branch, franchise, staff } from '../../db/schema/index.js'

/**
 * The invite gate. Google sign-in succeeds for any account; membership of this
 * table is what actually grants access.
 *
 * Not ctx-scoped, and deliberately so - this runs BEFORE a ctx exists. It is
 * the one repository function that may be called without one.
 */
export async function findUserByEmail(email: string) {
  const rows = await db
    .select({
      id: appUser.id,
      supabaseUid: appUser.supabaseUid,
      franchiseId: appUser.franchiseId,
      branchId: appUser.branchId,
      role: appUser.role,
      name: appUser.name,
      email: appUser.email,
      isActive: appUser.isActive,
      franchiseName: franchise.name,
      /** Set when Vylaura has suspended the whole business. Blocks sign-in. */
      franchiseSuspendedAt: franchise.suspendedAt,
      branchName: branch.name,
      branchCode: branch.code,
      branchSettings: branch.settings,
      staffId: staff.id,
    })
    .from(appUser)
    .innerJoin(franchise, eq(franchise.id, appUser.franchiseId))
    .leftJoin(branch, eq(branch.id, appUser.branchId))
    .leftJoin(staff, and(eq(staff.userId, appUser.id), isNull(staff.deletedAt)))
    .where(and(eq(appUser.email, email), isNull(appUser.deletedAt)))
    .limit(1)

  return rows[0] ?? null
}

/**
 * Backfills the Supabase user id on first successful sign-in. An admin creates
 * the row with an email only; this links it to the identity provider.
 */
export async function linkSupabaseUid(userId: string, supabaseUid: string) {
  await db
    .update(appUser)
    .set({ supabaseUid, updatedAt: new Date() })
    .where(eq(appUser.id, userId))
}
