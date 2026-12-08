import { and, count, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { appUser, branch, franchise, notification, review } from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import { resolveBranchScope } from '../../lib/context.js'
import { AppError, businessRule, notFound } from '../../lib/errors.js'
import { logger } from '../../lib/logger.js'
import { decryptSecret } from '../../lib/crypto.js'
import * as google from './google.client.js'
import { draftReply, isConfigured as aiConfigured, sentimentFor } from './ai-reply.js'

/**
 * Google Reviews with AI-drafted replies.
 *
 * THE RULE THAT MATTERS: a 4 or 5 star review gets its reply posted
 * automatically; anything at 3 or below is drafted and then WAITS for an
 * owner. These replies appear publicly under the salon's name forever, and an
 * unreviewed AI apology to an angry customer is worse than staying silent.
 *
 * Sentiment is derived from the star rating, never from the model - the thing
 * that decides whether to auto-publish has to be deterministic.
 */

export const isConfigured = () => google.isConfigured()
export const aiIsConfigured = aiConfigured

// ------------------------------------------------------------------ polling

/** Hourly. Pulls new reviews for every branch that has a linked location. */
export async function pollAllBranches() {
  /*
   * Only branches that have BOTH connected their own Google account and named a
   * location. Either alone is a half-finished setup, and polling it would just
   * produce a failure every hour.
   *
   * And not a branch already flagged as broken. A permanent failure - access
   * revoked, a location that does not exist - fails identically every hour, so
   * polling it again only burns quota until the owner reconnects or picks the
   * right location, both of which clear the flag.
   */
  const branches = await db
    .select({
      id: branch.id,
      name: branch.name,
      locationId: branch.googleLocationId,
      franchiseId: branch.franchiseId,
      refreshToken: branch.googleRefreshToken,
    })
    .from(branch)
    .where(and(
      isNull(branch.deletedAt),
      isNotNull(branch.googleLocationId),
      isNotNull(branch.googleRefreshToken),
      isNull(branch.googleConnectionError),
    ))

  if (branches.length === 0) {
    logger.debug('no branches have a Google location linked')
    return { branches: 0, newReviews: 0 }
  }

  let newReviews = 0

  for (const b of branches) {
    const token = decryptSecret(b.refreshToken)
    if (!token) {
      /*
       * The stored token will not decrypt - a changed or missing encryption
       * key. Flagging the branch is the only useful response: silently skipping
       * it forever would leave the feature looking connected while doing
       * nothing.
       */
      await flagConnectionBroken(b.id, 'The stored Google connection could not be read. Reconnect the branch.')
      logger.error({ branch: b.name }, 'google refresh token could not be decrypted')
      continue
    }

    const result = await google.fetchReviews(token, b.locationId!)
    if (!result.ok) {
      /*
       * `invalid_grant` means the salon revoked access, changed their password,
       * or the grant expired. Retrying it hourly burns quota and keeps the
       * dashboard looking healthy, so the branch is flagged and skipped until
       * somebody reconnects.
       */
      if (!result.retryable) {
        await flagConnectionBroken(b.id, result.error)
        google.forgetAccessToken(token)
      }
      logger.warn({ branch: b.name, error: result.error }, 'review poll failed')
      continue
    }

    for (const r of result.reviews) {
      // externalId is unique, so re-polling the same review is a no-op rather
      // than a duplicate row.
      const inserted = await db
        .insert(review)
        .values({
          branchId: b.id,
          externalId: r.externalId,
          authorName: r.authorName,
          rating: r.rating,
          text: r.text,
          postedAt: r.postedAt,
          sentiment: sentimentFor(r.rating),
          // Already answered on Google - nothing for us to do.
          replyStatus: r.hasReply ? 'skipped' : 'none',
        })
        .onConflictDoNothing({ target: review.externalId })
        .returning({ id: review.id })

      if (inserted[0] && !r.hasReply) {
        newReviews += 1
      }
    }
  }

  logger.info({ branches: branches.length, newReviews }, 'google reviews polled')
  return { branches: branches.length, newReviews, reviewIds: [] as string[] }
}

/** Reviews that still need a draft. Fed to the reply-generation job. */
export async function pendingDrafts(limit = 50) {
  return db
    .select({ id: review.id })
    .from(review)
    .where(and(eq(review.replyStatus, 'none'), isNull(review.aiReply)))
    .orderBy(desc(review.postedAt))
    .limit(limit)
}

// -------------------------------------------------------------- generation

/**
 * Drafts a reply and decides what happens to it.
 *
 * Positive -> posted to Google immediately, unless the branch has switched
 * automatic replies off (`reviewAutoReply: false`), in which case it is held
 * like any other.
 * Neutral or negative -> always held at awaiting_approval, and the branch's
 * owners get a notification so it does not sit unanswered.
 */
export async function generateReply(reviewId: string) {
  const rows = await db
    .select({
      review: review,
      branchName: branch.name,
      branchId: branch.id,
      locationId: branch.googleLocationId,
      refreshToken: branch.googleRefreshToken,
      branchSettings: branch.settings,
      franchiseId: branch.franchiseId,
      franchiseName: franchise.name,
    })
    .from(review)
    .innerJoin(branch, eq(branch.id, review.branchId))
    .innerJoin(franchise, eq(franchise.id, branch.franchiseId))
    .where(eq(review.id, reviewId))
    .limit(1)

  const found = rows[0]
  if (!found) return { drafted: false, reason: 'not-found' as const }
  if (found.review.replyStatus !== 'none') {
    return { drafted: false, reason: 'already-handled' as const }
  }

  const result = await draftReply({
    rating: found.review.rating,
    text: found.review.text,
    authorName: found.review.authorName,
    branchName: found.branchName,
    franchiseName: found.franchiseName,
  })

  if (!result.ok) {
    if (result.retryable) throw new Error(`Draft failed: ${result.error}`)
    logger.warn({ reviewId, error: result.error }, 'review draft failed permanently')
    return { drafted: false, reason: 'draft-failed' as const }
  }

  const sentiment = sentimentFor(found.review.rating)
  /*
   * Decided from the star rating and the salon's own switch - never from the
   * review text or the model's output, so nothing written in a review can
   * change it. The switch defaults to ON when absent (see BranchSettings).
   */
  const autoSend = sentiment === 'positive' && found.branchSettings?.reviewAutoReply !== false

  const branchToken = decryptSecret(found.refreshToken)

  if (autoSend && found.locationId && branchToken) {
    const posted = await google.postReply(
      branchToken,
      found.locationId,
      found.review.externalId,
      result.reply,
    )
    if (posted.ok) {
      await db.update(review)
        .set({
          aiReply: result.reply,
          replyStatus: 'sent',
          repliedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(review.id, reviewId))
      return { drafted: true, sent: true, sentiment }
    }
    if (posted.retryable) throw new Error(`Reply post failed: ${posted.error}`)
    // Held for a human below either way; a revoked connection is also flagged
    // so Settings asks the owner to reconnect.
    if (posted.revoked) await flagConnectionBroken(found.branchId, posted.error)
  }

  // Held for a human.
  await db.update(review)
    .set({ aiReply: result.reply, replyStatus: 'awaiting_approval', updatedAt: new Date() })
    .where(eq(review.id, reviewId))

  await notifyOwners(found.franchiseId, found.branchId, {
    type: sentiment === 'negative' ? 'negative_review' : 'new_review',
    title: `${found.review.rating}-star review needs a reply`,
    message: `${found.review.authorName ?? 'A customer'} left ${found.review.rating} stars at ${found.branchName}. A draft reply is ready for your approval.`,
  })

  return { drafted: true, sent: false, sentiment }
}

async function notifyOwners(franchiseId: string, branchId: string, n: {
  type: 'new_review' | 'negative_review'; title: string; message: string
}) {
  const recipients = await db
    .select({ id: appUser.id })
    .from(appUser)
    .where(and(
      eq(appUser.franchiseId, franchiseId),
      eq(appUser.isActive, true),
      isNull(appUser.deletedAt),
      sql`${appUser.role} in ('super_owner', 'owner')`,
      sql`(${appUser.role} = 'super_owner' or ${appUser.branchId} = ${branchId})`,
    ))

  for (const r of recipients) {
    await db.insert(notification).values({ userId: r.id, branchId, ...n })
  }
}

// ------------------------------------------------------------------ reading

export async function list(ctx: Ctx, query: {
  branchId?: string
  replyStatus?: 'none' | 'awaiting_approval' | 'sent' | 'skipped'
  page: number
  pageSize: number
}) {
  const branchId = resolveBranchScope(ctx, query.branchId)

  const where = and(
    eq(branch.franchiseId, ctx.franchiseId),
    branchId ? eq(review.branchId, branchId) : undefined,
    query.replyStatus ? eq(review.replyStatus, query.replyStatus) : undefined,
  )

  const [rows, total] = await Promise.all([
    db
      .select({
        id: review.id,
        rating: review.rating,
        authorName: review.authorName,
        text: review.text,
        sentiment: review.sentiment,
        aiReply: review.aiReply,
        replyStatus: review.replyStatus,
        postedAt: review.postedAt,
        repliedAt: review.repliedAt,
        branchName: branch.name,
      })
      .from(review)
      .innerJoin(branch, eq(branch.id, review.branchId))
      .where(where)
      .orderBy(desc(review.postedAt))
      .limit(query.pageSize)
      .offset((query.page - 1) * query.pageSize),
    db.select({ n: count() }).from(review)
      .innerJoin(branch, eq(branch.id, review.branchId)).where(where),
  ])

  return { rows, total: Number(total[0]?.n ?? 0) }
}

/** The stats bar: average, total, pending, auto-replied, rating spread. */
export async function stats(ctx: Ctx, branchIdParam?: string) {
  const branchId = resolveBranchScope(ctx, branchIdParam)
  const where = and(
    eq(branch.franchiseId, ctx.franchiseId),
    branchId ? eq(review.branchId, branchId) : undefined,
  )

  const rows = await db
    .select({ rating: review.rating, replyStatus: review.replyStatus, n: count() })
    .from(review)
    .innerJoin(branch, eq(branch.id, review.branchId))
    .where(where)
    .groupBy(review.rating, review.replyStatus)

  const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  let total = 0
  let ratingSum = 0
  let pending = 0
  let autoReplied = 0

  for (const r of rows) {
    const n = Number(r.n)
    total += n
    ratingSum += r.rating * n
    distribution[r.rating] = (distribution[r.rating] ?? 0) + n
    if (r.replyStatus === 'awaiting_approval') pending += n
    if (r.replyStatus === 'sent') autoReplied += n
  }

  return {
    total,
    averageRating: total === 0 ? '0.0' : (ratingSum / total).toFixed(1),
    pendingApproval: pending,
    replied: autoReplied,
    distribution,
  }
}

// ------------------------------------------------------------- owner actions

/** Approves the draft, or an edited version of it, and publishes to Google. */
export async function approveReply(ctx: Ctx, reviewId: string, editedReply?: string) {
  const rows = await db
    .select({
      review: review,
      locationId: branch.googleLocationId,
      branchId: branch.id,
      refreshToken: branch.googleRefreshToken,
    })
    .from(review)
    .innerJoin(branch, eq(branch.id, review.branchId))
    .where(and(eq(review.id, reviewId), eq(branch.franchiseId, ctx.franchiseId)))
    .limit(1)

  const found = rows[0]
  if (!found) throw notFound('Review')
  if (ctx.role !== 'super_owner' && found.branchId !== ctx.branchId) {
    throw new AppError('WRONG_BRANCH', 'That review belongs to another branch.')
  }
  if (found.review.replyStatus === 'sent') {
    throw businessRule('That review has already been replied to.')
  }

  const comment = (editedReply ?? found.review.aiReply ?? '').trim()
  if (!comment) throw businessRule('There is no reply to send.')

  if (!found.locationId) {
    throw businessRule('This branch is not linked to a Google location yet.')
  }

  const token = decryptSecret(found.refreshToken)
  if (!token) {
    throw businessRule(
      'This branch is not connected to Google, or the connection has stopped working. '
      + 'Reconnect it in Settings.',
    )
  }

  const posted = await google.postReply(token, found.locationId, found.review.externalId, comment)
  if (!posted.ok) {
    if (posted.revoked) {
      await flagConnectionBroken(found.branchId, posted.error)
      throw businessRule(
        'Google no longer accepts this branch\'s connection. Reconnect it in Settings, then approve the reply again.',
      )
    }
    throw new AppError('INTERNAL', `Google rejected the reply: ${posted.error}`)
  }

  const [updated] = await db.update(review)
    .set({
      aiReply: comment,
      replyStatus: 'sent',
      repliedAt: new Date(),
      approvedBy: ctx.userId,
      updatedAt: new Date(),
    })
    .where(eq(review.id, reviewId))
    .returning()

  return updated!
}

/**
 * Decides not to reply at all.
 *
 * Branch-scoped exactly as approveReply is. This was franchise-scoped only,
 * which let an Owner at one branch silently close a review belonging to
 * another - a cross-branch write, and one nobody would have noticed because
 * skipping leaves no visible trace on the other branch's screen.
 */
export async function skipReply(ctx: Ctx, reviewId: string) {
  const rows = await db
    .select({ branchId: review.branchId })
    .from(review)
    .innerJoin(branch, eq(branch.id, review.branchId))
    .where(and(eq(review.id, reviewId), eq(branch.franchiseId, ctx.franchiseId)))
    .limit(1)

  const found = rows[0]
  if (!found) throw notFound('Review')
  if (ctx.role !== 'super_owner' && found.branchId !== ctx.branchId) {
    throw new AppError('WRONG_BRANCH', 'That review belongs to another branch.')
  }

  const [updated] = await db.update(review)
    .set({ replyStatus: 'skipped', approvedBy: ctx.userId, updatedAt: new Date() })
    .where(eq(review.id, reviewId))
    .returning()

  if (!updated) throw notFound('Review')
  return updated
}

/**
 * Records that a branch's Google connection has stopped working.
 *
 * Surfaced in Settings as "Reconnect Google" rather than retried silently: a
 * feature that appears connected and quietly does nothing is worse than one
 * that says it is broken.
 */
async function flagConnectionBroken(branchId: string, reason: string) {
  await db.update(branch)
    .set({ googleConnectionError: reason, updatedAt: new Date() })
    .where(eq(branch.id, branchId))
}
