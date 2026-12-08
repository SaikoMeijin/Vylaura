import type { Ctx, Role } from '../../lib/context.js'
import { resolveBranchScope } from '../../lib/context.js'
import { AppError, notFound } from '../../lib/errors.js'
import { normalizePhone } from '../../lib/phone.js'
import * as repo from './user.repo.js'
import {
  assertMayCreateRole, assertMayManage, assertNotSelf, resolveTargetBranch,
} from './user.policy.js'

function shape(row: {
  id: string; name: string; email: string; phone: string | null
  role: Role; branchId: string | null; isActive: boolean
  hasSignedIn?: string | null; branchName?: string | null; branchCode?: string | null
}) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    branch: row.branchId
      ? { id: row.branchId, name: row.branchName ?? null, code: row.branchCode ?? null }
      : null,
    isActive: row.isActive,
    /** False means they have been invited but never signed in yet. */
    hasSignedIn: Boolean(row.hasSignedIn),
  }
}

/**
 * Explains a taken email without leaking across tenants.
 *
 * Inside your own salon, naming the holder is the useful answer - it is almost
 * always a revoked colleague still holding the address. Outside it, the only
 * safe answer is that the address is spoken for, because confirming WHO would
 * expose another salon's staff list one probe at a time.
 */
function emailConflict(
  ctx: Ctx,
  holder: { name: string; franchiseId: string; isActive: boolean; deletedAt: Date | null },
) {
  if (holder.franchiseId !== ctx.franchiseId) {
    return new AppError('CONFLICT', 'That email address is already in use.')
  }
  const revoked = Boolean(holder.deletedAt) || !holder.isActive
  return new AppError(
    'CONFLICT',
    revoked
      ? `${holder.name} still holds that email address. Restore them instead of reusing it.`
      : `${holder.name} is already using that email address.`,
  )
}

export async function list(ctx: Ctx, branchIdParam?: string) {
  const branchId = resolveBranchScope(ctx, branchIdParam)
  const rows = await repo.list(ctx, branchId)
  return rows.map(shape)
}

/**
 * Creates the app_user row that IS the invite.
 *
 * No email is sent and no password exists. The person signs in with Google;
 * the auth middleware looks their address up here, and finding this row is
 * what turns a valid Google login into access. No row, no entry.
 */
export async function invite(ctx: Ctx, input: {
  name: string
  email: string
  phone?: string | null
  role: Role
  branchId?: string | null
  alsoPerformsServices?: boolean
  commissionRate?: string
}) {
  assertMayCreateRole(ctx, input.role)
  const branchId = resolveTargetBranch(ctx, input.role, input.branchId)

  if (branchId && !(await repo.branchExists(ctx, branchId))) {
    throw notFound('Branch')
  }

  const email = input.email.trim().toLowerCase()
  const holder = await repo.findByEmailAnywhere(email)
  if (holder) throw emailConflict(ctx, holder)

  const created = await repo.create(ctx, {
    name: input.name,
    email,
    phone: input.phone ? normalizePhone(input.phone) : null,
    role: input.role,
    branchId,
    alsoPerformsServices: input.alsoPerformsServices ?? false,
    commissionRate: input.commissionRate,
  })

  // Hydrate the branch label so the create response matches the list shape -
  // otherwise the UI shows a freshly invited person with a blank branch.
  const label = branchId ? await repo.branchLabel(ctx, branchId) : null
  return shape({ ...created, branchName: label?.name, branchCode: label?.code })
}

export async function update(ctx: Ctx, id: string, patch: {
  name?: string; email?: string; phone?: string | null; isActive?: boolean
  role?: Role; branchId?: string
}) {
  assertNotSelf(ctx, id)

  const target = await repo.findById(ctx, id)
  if (!target) throw notFound('User')
  assertMayManage(ctx, target)

  const next: Record<string, unknown> = {}
  if (patch.name !== undefined) next.name = patch.name
  if (patch.isActive !== undefined) next.isActive = patch.isActive
  if (patch.phone !== undefined) {
    next.phone = patch.phone ? normalizePhone(patch.phone) : null
  }
  /*
   * CHANGING THE EMAIL CHANGES WHO CAN SIGN IN. There is no password, so this
   * row's address is the entire credential: setting it hands access to one
   * Google account and takes it from another. It is audited for that reason.
   *
   * THE IDENTITY BINDING MUST GO WITH IT. `supabaseUid` was bound to the
   * previous Google account and is verified on every later sign-in, so leaving
   * it in place would produce a row nobody can use - the new address arrives
   * with a different `sub`, fails the binding check, and is refused as an
   * expired session with no way to recover through the product. Clearing it
   * lets the new account bind on its first sign-in, exactly as an invite does.
   */
  if (patch.email !== undefined) {
    const email = patch.email.trim().toLowerCase()
    if (email !== target.email) {
      const holder = await repo.findByEmailAnywhere(email)
      if (holder && holder.id !== id) throw emailConflict(ctx, holder)
      next.email = email
      next.supabaseUid = null
    }
  }

  /*
   * PROMOTING OR DEMOTING SOMEBODY.
   *
   * Checked with assertMayCreateRole - the SAME function that governs invites,
   * deliberately, because "who may hand out this role" is one question and two
   * copies of the answer would drift. An Owner may set receptionist or staff
   * and is refused Owner; nobody may set Super Owner through the API.
   *
   * assertMayManage above has already refused an Owner editing another Owner,
   * and assertNotSelf has refused self-promotion. This is the third gate and
   * the one that decides the new value.
   */
  if (patch.role !== undefined && patch.role !== target.role) {
    assertMayCreateRole(ctx, patch.role)
    next.role = patch.role
  }

  if (patch.branchId !== undefined) {
    // Moving someone between branches is a Super Owner action; an Owner
    // reassigning staff to another branch would breach their own scope.
    if (ctx.role !== 'super_owner') {
      throw new AppError('FORBIDDEN', 'Only a Super Owner can move someone between branches.')
    }
    if (!(await repo.branchExists(ctx, patch.branchId))) throw notFound('Branch')
    next.branchId = patch.branchId
  }

  const row = await repo.update(ctx, id, next)
  if (!row) throw notFound('User')
  return shape(row)
}

/** Revokes access. The row is kept so historical invoices still resolve. */
export async function revoke(ctx: Ctx, id: string) {
  assertNotSelf(ctx, id)

  const target = await repo.findById(ctx, id)
  if (!target) throw notFound('User')
  assertMayManage(ctx, target)

  const row = await repo.deactivate(ctx, id)
  if (!row) throw notFound('User')
  return { id: row.id }
}
