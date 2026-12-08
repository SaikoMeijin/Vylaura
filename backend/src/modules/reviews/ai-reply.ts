import Anthropic from '@anthropic-ai/sdk'
import { env } from '../../config/env.js'
import { logger } from '../../lib/logger.js'

/**
 * Drafts replies to Google reviews with Claude Haiku 4.5.
 *
 * These replies are posted publicly under the salon's Google Business Profile,
 * permanently, in the owner's name. That is why positive replies auto-send but
 * anything negative is held for a human - an AI apology to an angry customer,
 * published without anyone reading it, is worse than no reply at all.
 *
 * Cost is negligible: ~400 input + ~120 output tokens per reply, so roughly
 * Rs 1,000/month even at 25 branches.
 */

let client: Anthropic | null = null

export function isConfigured(): boolean {
  return Boolean(env.ANTHROPIC_API_KEY)
}

function getClient(): Anthropic {
  if (!client) {
    client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })
  }
  return client
}

export type ReviewInput = {
  rating: number
  text: string | null
  authorName: string | null
  branchName: string
  franchiseName: string
}

export type Sentiment = 'positive' | 'neutral' | 'negative'

/**
 * Sentiment comes from the STAR RATING, not from the model.
 *
 * The rating is what decides whether a reply auto-sends, so it must be
 * deterministic and auditable. Letting a language model classify sentiment
 * would mean an unlucky classification could publish an unreviewed reply to a
 * one-star review.
 */
export function sentimentFor(rating: number): Sentiment {
  if (rating >= 4) return 'positive'
  if (rating === 3) return 'neutral'
  return 'negative'
}

export type ReplyResult =
  | { ok: true; reply: string }
  | { ok: false; error: string; retryable: boolean }

const SYSTEM = `You write short public replies to Google reviews on behalf of an Indian salon.

Rules:
- 2 to 3 sentences. Never longer.
- Warm and specific. If the reviewer named a service or a staff member, mention it.
- Sign off as the salon team, never as an individual.
- Plain text only. No markdown, no emoji, no hashtags.
- Never invent facts: no discounts, no promises of free services, no claims about what happened.
- For an unhappy reviewer: acknowledge the specific problem, apologise once without grovelling, and invite them to contact the salon directly. Do not be defensive and do not argue.
- Write in the language the review is written in. If it is Hinglish, reply in Hinglish.`

export async function draftReply(input: ReviewInput): Promise<ReplyResult> {
  if (!isConfigured()) {
    return { ok: false, error: 'ANTHROPIC_API_KEY is not set.', retryable: false }
  }

  const sentiment = sentimentFor(input.rating)

  const prompt = [
    `Salon: ${input.franchiseName} (${input.branchName})`,
    `Reviewer: ${input.authorName ?? 'Anonymous'}`,
    `Rating: ${input.rating} out of 5 (${sentiment})`,
    `Review: ${input.text?.trim() || '(no written review, rating only)'}`,
    '',
    'Write the reply now. Output only the reply text.',
  ].join('\n')

  try {
    const response = await getClient().messages.create({
      model: env.LLM_MODEL,
      // A 2-3 sentence reply. Deliberately short output, not a cost shortcut.
      max_tokens: 400,
      system: SYSTEM,
      messages: [{ role: 'user', content: prompt }],
    })

    // response.content is a discriminated union - narrow before reading .text.
    const reply = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim()

    if (!reply) {
      return { ok: false, error: 'The model returned an empty reply.', retryable: true }
    }
    if (response.stop_reason === 'max_tokens') {
      // A truncated public reply is worse than none - fail and let it retry.
      return { ok: false, error: 'Reply was cut off.', retryable: true }
    }

    return { ok: true, reply }
  } catch (err) {
    // Most specific first. APIConnectionError before APIError - in the
    // TypeScript SDK it is a subclass, so the order matters.
    if (err instanceof Anthropic.NotFoundError) {
      logger.error({ err, model: env.LLM_MODEL }, 'unknown model id')
      return { ok: false, error: `Unknown model: ${env.LLM_MODEL}`, retryable: false }
    }
    if (err instanceof Anthropic.AuthenticationError) {
      return { ok: false, error: 'Anthropic API key rejected.', retryable: false }
    }
    if (err instanceof Anthropic.BadRequestError) {
      return { ok: false, error: err.message, retryable: false }
    }
    if (err instanceof Anthropic.RateLimitError) {
      return { ok: false, error: 'Rate limited by Anthropic.', retryable: true }
    }
    if (err instanceof Anthropic.APIConnectionError) {
      return { ok: false, error: 'Could not reach Anthropic.', retryable: true }
    }
    if (err instanceof Anthropic.APIError) {
      return { ok: false, error: err.message, retryable: err.status >= 500 }
    }
    logger.error({ err }, 'unexpected error drafting review reply')
    return { ok: false, error: String(err), retryable: true }
  }
}
