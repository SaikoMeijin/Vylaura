import { Router } from 'express'
import { z } from 'zod'
import { and, asc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { appUser, branch, staff } from '../../db/schema/index.js'
import type { BranchSettings } from '../../db/schema/core.js'
import { requireCtx } from '../../lib/context.js'
import { AppError, isUniqueViolation, notFound } from '../../lib/errors.js'
import { created, ok } from '../../lib/respond.js'
import { validate } from '../../middleware/validate.js'
import { requireOwner, requireSuperOwner } from '../../middleware/rbac.js'
import { audit } from '../../lib/audit.js'
import { decodeDataUrl, uploadLogo } from './logo.js'
import {
  buildAuthUrl, exchangeCode, oauthConfigured, revokeToken, whyNotConfigured,
} from '../reviews/google-oauth.js'
import { listLocations } from '../reviews/google.client.js'
import { decryptSecret } from '../../lib/crypto.js'

/**
 * Branch management is small enough to live in one file, but the rules are not
 * trivial: only a Super Owner may add or archive a branch, while an Owner may
 * adjust their own branch's settings (goal, hours, review link) and nobody
 * else's.
 *
 * NOTE: this reads `db` directly rather than through a *.repo.ts. It is
 * exempted deliberately - see the eslint override at the bottom of
 * eslint.config.js - because every query here is a single franchise-scoped
 * statement and a separate repo file would be pure ceremony.
 */
/**
 * A branch row, as it may leave the server.
 *
 * `google_refresh_token` is the salon's standing grant to its Google Business
 * Profile. It is stored encrypted, but the ciphertext has no business in a
 * browser: nothing on screen uses it, and every copy that leaves the server is
 * one more place it can be lifted from, waiting on the day the key leaks. The
 * routes below used to return the whole row - `db.select()` and `.returning()`
 * with no column list - so it went to every Owner's browser with each branch.
 *
 * Every branch route answers through this. Whether a branch is connected is
 * reported by GET /branches/:id/google, which says so without the token.
 */
function forClient<T extends { googleRefreshToken: string | null; deletedAt: Date | null }>(row: T) {
  const { googleRefreshToken: _token, ...rest } = row
  return { ...rest, isArchived: rest.deletedAt !== null }
}

export const branchRoutes = Router()

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time, e.g. 10:00')

/**
 * WHAT A SALON MAY EDIT ABOUT ITS OWN BRANCH.
 *
 * `whatsappMonthlyMarketingCap` IS DELIBERATELY ABSENT AND MUST STAY ABSENT.
 *
 * Marketing messages cost real money at Meta and are billed on to the salon
 * beyond the included allowance. While the cap lived here, the party paying the
 * overage could raise their own ceiling - from the 300 default to 100,000 - so
 * it was not a limit, it was a suggestion. It is now set from the platform
 * admin surface only; see modules/platform/platform.routes.ts.
 *
 * The value still lives in the same `settings` blob and still defaults to 300.
 * Nothing about storage changed, only who may write it.
 *
 * An older client still sending the key is IGNORED rather than refused: Zod
 * strips unknown keys by default, so a stale browser tab mid-deploy silently
 * fails to change the cap instead of erroring on an otherwise valid save of
 * opening hours. `whatsapp-quota-authority.test.ts` asserts both halves.
 */
export const settingsSchema = z.object({
  monthlyRevenueGoal: z.number().int().min(0).max(100_000_000),
  lowStockThresholdDefault: z.number().int().min(0).max(1000),
  operatingHours: z.object({ open: hhmm, close: hhmm }),
  /**
   * Drawn on the invoice PDF and used for on-screen branding.
   *
   * https only, and refused at the edge rather than only at fetch time. The
   * server retrieves this URL to draw the logo, so an http or internal address
   * here is the first half of a server-side request forgery - see
   * lib/safe-fetch.ts for the second line of defence.
   */
  logoUrl: z.string().url().max(500).refine(
    (value) => value.startsWith('https://'),
    { message: 'The logo URL must start with https://' },
  ),
  /** Post replies to 4-5 star reviews without approval. See BranchSettings. */
  reviewAutoReply: z.boolean(),
}).partial()

const createBranchSchema = z.object({
  /** Becomes the invoice-number prefix, e.g. MUM01-000123. */
  code: z.string().trim().min(2).max(10).regex(/^[A-Z0-9]+$/, 'Use capitals and digits only, e.g. MUM01'),
  name: z.string().trim().min(1, 'Enter a name.').max(120),
  address: z.string().trim().max(300).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  googleReviewUrl: z.string().url().nullable().optional(),
  /**
   * The reviews API's own address for the location, `accounts/{a}/locations/{l}`.
   * Chosen from GET /branches/:id/google/locations rather than typed: anything
   * else is a value Google will refuse an hour later, from the poller, where
   * nobody sees it.
   */
  googleLocationId: z.string().trim()
    .regex(/^accounts\/\d+\/locations\/\d+$/, 'Choose the location from the list Google provides.')
    .nullable().optional(),
  settings: settingsSchema.optional(),
})

const updateBranchSchema = createBranchSchema
  .omit({ code: true })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' })

const DEFAULT_SETTINGS: BranchSettings = {
  monthlyRevenueGoal: 600_000,
  lowStockThresholdDefault: 5,
  whatsappMonthlyMarketingCap: 300,
  operatingHours: { open: '06:00', close: '22:00' },
}

/**
 * `?includeArchived=true` is Super Owner only, and is what the archive list is
 * built from. Everything else - the branch switcher, the billing screen, staff
 * assignment - calls this without it and must never see an archived branch.
 */
const listQuerySchema = z.object({
  includeArchived: z.enum(['true', 'false']).optional(),
})

branchRoutes.get('/', requireOwner, validate(listQuerySchema, 'query'), async (req, res) => {
  const ctx = requireCtx(req)
  const wantsArchived = (req.query as { includeArchived?: string }).includeArchived === 'true'
    && ctx.role === 'super_owner'

  const rows = await db
    .select()
    .from(branch)
    .where(and(
      eq(branch.franchiseId, ctx.franchiseId),
      wantsArchived ? undefined : isNull(branch.deletedAt),
    ))
    .orderBy(asc(branch.code))

  // An Owner sees only their own branch; a Super Owner sees the whole chain.
  const visible = ctx.role === 'super_owner'
    ? rows
    : rows.filter((b) => b.id === ctx.branchId)

  /*
   * `deletedAt` IS the archive marker for a branch, and the shape sent to the
   * client says so in a word the client can act on. Nothing deletes a branch.
   */
  ok(res, visible.map(forClient))
})

branchRoutes.post('/', requireSuperOwner, validate(createBranchSchema), async (req, res) => {
  const ctx = requireCtx(req)
  const body = req.body as z.infer<typeof createBranchSchema>

  try {
    const [row] = await db.insert(branch).values({
      franchiseId: ctx.franchiseId,
      code: body.code,
      name: body.name,
      address: body.address ?? null,
      phone: body.phone ?? null,
      googleReviewUrl: body.googleReviewUrl ?? null,
      googleLocationId: body.googleLocationId ?? null,
      settings: { ...DEFAULT_SETTINGS, ...body.settings },
    }).returning()

    /*
     * A new branch is a new invoice-number series and a new place money can be
     * taken. Worth recording who opened it.
     */
    audit(req, {
      action: 'branch.created',
      entity: 'branch',
      entityId: row!.id,
      branchId: row!.id,
      details: { code: row!.code, name: row!.name },
    })

    created(res, forClient(row!))
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new AppError('CONFLICT', `Branch code "${body.code}" is already in use.`)
    }
    throw err
  }
})

branchRoutes.patch('/:id', requireOwner, validate(updateBranchSchema), async (req, res) => {
  const ctx = requireCtx(req)
  const id = String(req.params.id)

  if (ctx.role !== 'super_owner' && id !== ctx.branchId) {
    throw new AppError('WRONG_BRANCH', 'You can only change your own branch.')
  }

  const body = req.body as z.infer<typeof updateBranchSchema>

  const existing = await db.select().from(branch)
    .where(and(
      eq(branch.id, id),
      eq(branch.franchiseId, ctx.franchiseId),
      isNull(branch.deletedAt),
    ))
    .limit(1)

  if (!existing[0]) throw notFound('Branch')

  const patch: Record<string, unknown> = { updatedAt: new Date() }
  for (const key of ['name', 'address', 'phone', 'googleReviewUrl', 'googleLocationId'] as const) {
    if (body[key] !== undefined) patch[key] = body[key]
  }
  /*
   * A new location is a fresh start for the connection. The usual reason for a
   * flagged connection that is NOT a revoked token is the wrong location, and
   * the poller skips flagged branches - so without this, choosing the right
   * location would change nothing until the owner also reconnected.
   */
  if (body.googleLocationId !== undefined && body.googleLocationId !== existing[0].googleLocationId) {
    patch.googleConnectionError = null
  }
  // Settings merge rather than replace, so changing the goal does not wipe
  // the operating hours.
  if (body.settings) {
    patch.settings = { ...existing[0].settings, ...body.settings }
  }

  const [row] = await db.update(branch).set(patch).where(eq(branch.id, id)).returning()

  // The revenue goal, the review link and the logo URL all live here, and the
  // logo URL is fetched server-side - so a change to it is worth a record.
  audit(req, {
    action: 'branch.updated',
    entity: 'branch',
    entityId: id,
    branchId: id,
    details: { fields: Object.keys(body as object) },
  })

  ok(res, forClient(row!))
})

/**
 * ARCHIVE. There is deliberately no delete.
 *
 * A branch carries every invoice ever raised at that location, the staff who
 * worked there, and the stock that moved through it. Deleting one would either
 * orphan all of that or destroy it, and neither is recoverable from a mistaken
 * click. So the destructive operation does not exist: a branch is archived,
 * which withdraws it from every operational list and can be undone.
 *
 * The branch code stays reserved while archived, on purpose. Reusing it would
 * produce a second MUM01-000001 and break invoice-number uniqueness across the
 * whole franchise history.
 */
branchRoutes.post('/:id/archive', requireSuperOwner, async (req, res) => {
  const ctx = requireCtx(req)
  const id = String(req.params.id)

  const [target] = await db.select().from(branch)
    .where(and(eq(branch.id, id), eq(branch.franchiseId, ctx.franchiseId)))
    .limit(1)

  if (!target) throw notFound('Branch')
  if (target.deletedAt) {
    throw new AppError('CONFLICT', `${target.name} is already archived.`)
  }

  /*
   * REFUSE IF IT IS THE LAST ONE. A franchise with no active branch cannot
   * raise a bill, and the Super Owner would have no branch to switch to in
   * order to undo it.
   */
  const branchRows = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(branch)
    .where(and(eq(branch.franchiseId, ctx.franchiseId), isNull(branch.deletedAt)))
  const activeBranches = branchRows[0]?.n ?? 0

  if (activeBranches <= 1) {
    throw new AppError(
      'BUSINESS_RULE',
      'This is your only active branch. A franchise needs at least one, so this cannot be archived.',
    )
  }

  const now = new Date()

  /*
   * THE BRANCH AND ITS PEOPLE GO TOGETHER, IN ONE TRANSACTION.
   *
   * `authenticate` builds a user's context from their own branch id and does
   * not check the branch is still active. Archiving the branch alone would
   * leave its Owner signed in and working against a branch that appears in no
   * list - so the logins go down with it, and take effect on that person's very
   * next request.
   *
   * Staff rows go too. They are the people who perform services, they are
   * pinned to a branch, and leaving them active would keep an archived branch's
   * barbers in the staff picker and the leaderboard.
   *
   * ONLY ROWS THAT WERE ACTIVE ARE TOUCHED, and each one is marked. Restore
   * reactivates only the marked rows, so somebody who had been revoked
   * deliberately before the archive stays revoked. Reinstating them as a side
   * effect of an unrelated action would be a silent grant of access.
   */
  const archived = await db.transaction(async (tx) => {
    const users = await tx.update(appUser)
      .set({ isActive: false, archivedWithBranchAt: now, updatedAt: now })
      .where(and(
        eq(appUser.branchId, id),
        eq(appUser.franchiseId, ctx.franchiseId),
        eq(appUser.isActive, true),
        // Belt and braces: a Super Owner has no branch, so cannot be in this
        // set, but locking yourself out mid-request is not a failure mode
        // worth leaving to inference.
        ne(appUser.id, ctx.userId),
      ))
      .returning({ id: appUser.id })

    const staffRows = await tx.update(staff)
      .set({ isActive: false, archivedWithBranchAt: now, updatedAt: now })
      .where(and(
        eq(staff.branchId, id),
        eq(staff.franchiseId, ctx.franchiseId),
        eq(staff.isActive, true),
        isNull(staff.deletedAt),
      ))
      .returning({ id: staff.id })

    const [updated] = await tx.update(branch)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(branch.id, id), eq(branch.franchiseId, ctx.franchiseId)))
      .returning()

    return { branch: updated!, users: users.length, staff: staffRows.length }
  })

  audit(req, {
    action: 'branch.archived',
    entity: 'branch',
    entityId: id,
    branchId: id,
    details: {
      code: archived.branch.code,
      name: archived.branch.name,
      usersDeactivated: archived.users,
      staffDeactivated: archived.staff,
    },
  })

  ok(res, {
    ...forClient(archived.branch),
    usersArchived: archived.users,
    staffArchived: archived.staff,
  })
})

/**
 * Puts an archived branch back into service, with the people who went down
 * with it. The mistake is undoable.
 */
branchRoutes.post('/:id/restore', requireSuperOwner, async (req, res) => {
  const ctx = requireCtx(req)
  const id = String(req.params.id)

  const [target] = await db.select().from(branch)
    .where(and(eq(branch.id, id), eq(branch.franchiseId, ctx.franchiseId)))
    .limit(1)

  if (!target) throw notFound('Branch')
  if (!target.deletedAt) {
    throw new AppError('CONFLICT', `${target.name} is already active.`)
  }

  const now = new Date()

  const restored = await db.transaction(async (tx) => {
    /*
     * ONLY THE MARKED ROWS. Anyone deactivated for their own reasons before
     * the archive has no marker and stays deactivated - restoring a branch
     * must not quietly hand access back to somebody it was taken from.
     */
    const users = await tx.update(appUser)
      .set({ isActive: true, archivedWithBranchAt: null, updatedAt: now })
      .where(and(
        eq(appUser.branchId, id),
        eq(appUser.franchiseId, ctx.franchiseId),
        isNotNull(appUser.archivedWithBranchAt),
      ))
      .returning({ id: appUser.id })

    const staffRows = await tx.update(staff)
      .set({ isActive: true, archivedWithBranchAt: null, updatedAt: now })
      .where(and(
        eq(staff.branchId, id),
        eq(staff.franchiseId, ctx.franchiseId),
        isNotNull(staff.archivedWithBranchAt),
        isNull(staff.deletedAt),
      ))
      .returning({ id: staff.id })

    const [updated] = await tx.update(branch)
      .set({ deletedAt: null, updatedAt: now })
      .where(and(eq(branch.id, id), eq(branch.franchiseId, ctx.franchiseId)))
      .returning()

    return { branch: updated!, users: users.length, staff: staffRows.length }
  })

  audit(req, {
    action: 'branch.restored',
    entity: 'branch',
    entityId: id,
    branchId: id,
    details: {
      code: restored.branch.code,
      name: restored.branch.name,
      usersReactivated: restored.users,
      staffReactivated: restored.staff,
    },
  })

  ok(res, {
    ...forClient(restored.branch),
    usersRestored: restored.users,
    staffRestored: restored.staff,
  })
})

/**
 * Uploads a logo image and returns its URL.
 *
 * Owners are not expected to know what "a publicly reachable image URL" means,
 * and asking them to find one is how a salon ends up with no logo on its bills.
 * The URL field stays for anyone who already hosts theirs; this is the other
 * way in.
 *
 * Owner+, and scoped: an Owner may only upload for their own branch.
 */
branchRoutes.post(
  '/:id/logo',
  requireOwner,
  validate(z.object({
    /** A `data:image/png;base64,...` string, produced by the browser. */
    image: z.string().min(1).max(3_000_000),
  })),
  async (req, res) => {
    const ctx = requireCtx(req)
    const id = String(req.params.id)

    if (ctx.role !== 'super_owner' && id !== ctx.branchId) {
      throw new AppError('WRONG_BRANCH', 'You can only change your own branch.')
    }

    const [existing] = await db.select().from(branch)
      .where(and(
        eq(branch.id, id),
        eq(branch.franchiseId, ctx.franchiseId),
        isNull(branch.deletedAt),
      ))
      .limit(1)
    if (!existing) throw notFound('Branch')

    const image = decodeDataUrl((req.body as { image: string }).image)
    const url = await uploadLogo(id, image)

    const [row] = await db.update(branch)
      .set({
        settings: { ...existing.settings, logoUrl: url },
        updatedAt: new Date(),
      })
      .where(eq(branch.id, id))
      .returning()

    audit(req, {
      action: 'branch.updated',
      entity: 'branch',
      entityId: id,
      branchId: id,
      details: { fields: ['logoUrl'], via: 'upload' },
    })

    ok(res, forClient(row!))
  },
)

/**
 * ------------------------------------------------------------------------
 * GOOGLE BUSINESS PROFILE, PER SALON
 *
 * Each branch authorises Vylaura under its OWN Google account and can revoke it
 * at any time. The refresh token is stored encrypted against the branch.
 *
 * An Owner may connect their own branch; a Super Owner may connect any branch
 * in the franchise. Both checks are server-side, and the signed OAuth state
 * carries the branch the flow was started for so the two cannot be mixed up.
 * ------------------------------------------------------------------------
 */

/** Loads a branch the caller is actually allowed to act on. */
async function branchForConnection(ctx: ReturnType<typeof requireCtx>, id: string) {
  if (ctx.role !== 'super_owner' && id !== ctx.branchId) {
    throw new AppError('WRONG_BRANCH', 'You can only change your own branch.')
  }
  const [row] = await db.select().from(branch)
    .where(and(
      eq(branch.id, id),
      eq(branch.franchiseId, ctx.franchiseId),
      isNull(branch.deletedAt),
    ))
    .limit(1)
  if (!row) throw notFound('Branch')
  return row
}

/**
 * The Google locations this branch's connection can reach, to choose from.
 *
 * Nothing is stored here: the owner picks one and the screen saves only its id
 * with PATCH /branches/:id. If Google has revoked the connection, the branch is
 * flagged exactly as the poller would flag it, and the owner is told to
 * reconnect rather than shown an empty list.
 */
branchRoutes.get('/:id/google/locations', requireOwner, async (req, res) => {
  const ctx = requireCtx(req)
  const row = await branchForConnection(ctx, String(req.params.id))

  const token = decryptSecret(row.googleRefreshToken)
  if (!token) {
    throw new AppError('BUSINESS_RULE', 'Connect this branch to Google first.')
  }

  const result = await listLocations(token)
  if (!result.ok) {
    if (result.revoked) {
      await db.update(branch)
        .set({ googleConnectionError: result.error, updatedAt: new Date() })
        .where(eq(branch.id, row.id))
      throw new AppError('BUSINESS_RULE', 'Google no longer accepts this connection. Reconnect it, then choose the location.')
    }
    throw new AppError('INTERNAL', 'Google did not return your locations. Please try again.')
  }

  ok(res, result.locations)
})

/** Whether this branch is connected, and if not, why it cannot be. */
branchRoutes.get('/:id/google', requireOwner, async (req, res) => {
  const ctx = requireCtx(req)
  const row = await branchForConnection(ctx, String(req.params.id))

  ok(res, {
    connected: Boolean(row.googleRefreshToken),
    accountEmail: row.googleAccountEmail,
    connectedAt: row.googleConnectedAt,
    locationId: row.googleLocationId,
    /** Set when Google has since refused the token. Prompts a reconnect. */
    error: row.googleConnectionError,
    /** False means the server is missing credentials, not the salon. */
    available: oauthConfigured(),
    unavailableReason: whyNotConfigured(),
  })
})

/**
 * Step one: where to send the owner.
 *
 * The URL is built server-side so the client never handles the client id, the
 * scope list or the state signing.
 */
branchRoutes.post('/:id/google/auth-url', requireOwner, async (req, res) => {
  const ctx = requireCtx(req)
  const row = await branchForConnection(ctx, String(req.params.id))
  ok(res, { url: buildAuthUrl(row.id, ctx.franchiseId) })
})

/**
 * Step two: the dashboard hands back the code Google gave it.
 *
 * Authenticated like any other request, which is the reason the redirect lands
 * on the frontend rather than here.
 */
branchRoutes.post(
  '/:id/google/connect',
  requireOwner,
  validate(z.object({
    code: z.string().trim().min(1).max(2000),
    state: z.string().trim().min(1).max(2000),
  })),
  async (req, res) => {
    const ctx = requireCtx(req)
    const row = await branchForConnection(ctx, String(req.params.id))
    const body = req.body as { code: string; state: string }

    const result = await exchangeCode({
      code: body.code,
      state: body.state,
      branchId: row.id,
      franchiseId: ctx.franchiseId,
    })

    const [updated] = await db.update(branch)
      .set({
        googleRefreshToken: result.refreshTokenEncrypted,
        googleAccountEmail: result.accountEmail,
        googleConnectedAt: new Date(),
        googleConnectionError: null,
        updatedAt: new Date(),
      })
      .where(eq(branch.id, row.id))
      .returning()

    audit(req, {
      action: 'branch.updated',
      entity: 'branch',
      entityId: row.id,
      branchId: row.id,
      details: { googleConnected: true, account: result.accountEmail },
    })

    ok(res, {
      connected: true,
      accountEmail: updated!.googleAccountEmail,
      connectedAt: updated!.googleConnectedAt,
      locationId: updated!.googleLocationId,
      error: null,
    })
  },
)

/**
 * Disconnect, and actually revoke rather than merely forgetting.
 *
 * The local row is cleared whether or not Google accepts the revocation - a
 * salon that already revoked from their own account settings must still be able
 * to tidy up here.
 */
branchRoutes.post('/:id/google/disconnect', requireOwner, async (req, res) => {
  const ctx = requireCtx(req)
  const row = await branchForConnection(ctx, String(req.params.id))

  const token = decryptSecret(row.googleRefreshToken)
  const revoked = token ? await revokeToken(token) : false

  await db.update(branch)
    .set({
      googleRefreshToken: null,
      googleAccountEmail: null,
      googleConnectedAt: null,
      googleConnectionError: null,
      updatedAt: new Date(),
    })
    .where(eq(branch.id, row.id))

  audit(req, {
    action: 'branch.updated',
    entity: 'branch',
    entityId: row.id,
    branchId: row.id,
    details: { googleConnected: false, revokedAtGoogle: revoked },
  })

  ok(res, { connected: false, revokedAtGoogle: revoked })
})
