import { and, desc, eq } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { termsAcceptance, LEGAL_VERSIONS } from '../../db/schema/legal.js'
import { appUser } from '../../db/schema/core.js'
import type { Ctx } from '../../lib/context.js'

/**
 * The acceptance record. Append only - there is no update and no delete here,
 * and the database refuses both anyway (see drizzle/0029, 0030).
 */

/**
 * The most recent acceptance for this salon, whatever version it named.
 *
 * Scoped by franchise like everything else. Ordered by acceptedAt rather than
 * filtered to the current version, because the caller needs to distinguish
 * "never accepted anything" from "accepted an older version" - the second is
 * a re-ask, the first is a first-run.
 */
export async function latestAcceptance(ctx: Ctx) {
  const [row] = await db
    .select()
    .from(termsAcceptance)
    .where(eq(termsAcceptance.franchiseId, ctx.franchiseId))
    .orderBy(desc(termsAcceptance.acceptedAt))
    .limit(1)

  return row ?? null
}

/**
 * Whether this salon has accepted the versions currently in force.
 *
 * Compares against LEGAL_VERSIONS, which the SERVER owns. A client that could
 * say what it was accepting could claim to have accepted something nobody was
 * shown.
 */
export async function acceptanceStatus(ctx: Ctx) {
  const latest = await latestAcceptance(ctx)

  const current =
    latest !== null
    && latest.termsVersion === LEGAL_VERSIONS.terms
    && latest.privacyVersion === LEGAL_VERSIONS.privacy

  return {
    required: LEGAL_VERSIONS,
    accepted: current,
    acceptedAt: latest?.acceptedAt ?? null,
    acceptedByName: latest?.acceptedByName ?? null,
    /** What they last agreed to, when it is not the current pair. */
    acceptedVersions: latest
      ? { terms: latest.termsVersion, privacy: latest.privacyVersion }
      : null,
  }
}

/**
 * Records an acceptance. A NEW ROW, always.
 *
 * The name and email are COPIED rather than joined at read time.
 * `app_user.email` is the credential and is editable - PATCH /users/:id can
 * move access to a different Google account - so a join would silently rewrite
 * history to say somebody else accepted.
 *
 * The versions come from LEGAL_VERSIONS, not from the request.
 */
export async function recordAcceptance(ctx: Ctx, meta: {
  ipAddress: string | null
  userAgent: string | null
}) {
  /*
   * Read the display name HERE, at write time, and copy it in. Reading it in
   * the route and passing it down would be the same value, but this keeps the
   * one guarantee that matters in one place: what is stored is who it was on
   * the day, not who the row resolves to whenever somebody looks later.
   */
  const [who] = await db
    .select({ name: appUser.name })
    .from(appUser)
    .where(eq(appUser.id, ctx.userId))
    .limit(1)

  const [row] = await db
    .insert(termsAcceptance)
    .values({
      franchiseId: ctx.franchiseId,
      acceptedById: ctx.userId,
      acceptedByEmail: ctx.email,
      acceptedByName: who?.name ?? ctx.email,
      termsVersion: LEGAL_VERSIONS.terms,
      privacyVersion: LEGAL_VERSIONS.privacy,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    })
    .returning()

  return row!
}

/**
 * For the platform admin surface: which salons have not accepted the current
 * versions. Counts and configuration only - it reads no salon data.
 */
export async function franchiseAcceptance(franchiseId: string) {
  const [row] = await db
    .select()
    .from(termsAcceptance)
    .where(and(
      eq(termsAcceptance.franchiseId, franchiseId),
      eq(termsAcceptance.termsVersion, LEGAL_VERSIONS.terms),
      eq(termsAcceptance.privacyVersion, LEGAL_VERSIONS.privacy),
    ))
    .orderBy(desc(termsAcceptance.acceptedAt))
    .limit(1)

  return row ?? null
}
