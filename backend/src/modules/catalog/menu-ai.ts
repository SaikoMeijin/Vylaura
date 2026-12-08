import Anthropic from '@anthropic-ai/sdk'
import { env } from '../../config/env.js'
import { AppError } from '../../lib/errors.js'
import { logger } from '../../lib/logger.js'
import type { DraftService, MenuDraft } from './menu-import.js'
import { withDuplicateWarnings } from './menu-import.js'

/**
 * Turning a pasted price list into a draft.
 *
 * WHY TEXT AND NOT AN IMAGE. A salon's menu reaches this box however they have
 * it: typed, copied out of a Word file, or read off a photo by whatever tool
 * they already use. Structuring text needs no vision integration, costs a
 * fraction as much, and keeps the messy part inside our product where failures
 * are visible and fixable.
 *
 * WHAT THIS IS NOT. It is not accurate enough to trust unreviewed, and no
 * extraction is. A model that reads Rs 299 as 2990 does not throw an error; it
 * returns a confident, plausible catalogue that overcharges every customer
 * until somebody notices. So this produces a DRAFT and nothing else. The commit
 * step is a separate, deliberate act by a person looking at the numbers.
 *
 * The spreadsheet template is the exact path. This one saves typing.
 */

let client: Anthropic | null = null

export function isConfigured(): boolean {
  return Boolean(env.ANTHROPIC_API_KEY)
}

function getClient(): Anthropic {
  if (!client) {
    if (!env.ANTHROPIC_API_KEY) {
      throw new AppError(
        'BUSINESS_RULE',
        'Reading a pasted menu is not switched on for this server. '
        + 'Use the spreadsheet template instead.',
      )
    }
    client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })
  }
  return client
}

const SYSTEM = `You convert a salon's price list into structured data.

Return ONLY a JSON array. No prose, no markdown fences, no explanation.

Each element:
{"category":string,"name":string,"price":number,"gender":"male"|"female"|"unisex","isPriceVariable":boolean}

Rules:
- category is the heading the service sits under. If the list has no headings, use "Services".
- name is the service as written. Do not rewrite, expand or translate it.
- price is a plain number. Strip Rs, the rupee sign, commas and /-.
- gender: "male" for a men's section, "female" for a women's or ladies' section,
  otherwise "unisex".
- isPriceVariable is true when the price is a minimum: "starting at", "onwards",
  "from", "1500+", or a range like "1500-3000". For a range use the LOWER number.
- COPY PRICES EXACTLY AS WRITTEN. Never round, never convert, never infer a
  price that is not there.
- If a line has no readable price, still include it with price 0. Do not guess.
- Ignore headings, phone numbers, addresses, opening hours and marketing text.

Output the array and nothing else.`

/** What the model is asked to return, before it is trusted. */
type RawService = {
  category?: unknown
  name?: unknown
  price?: unknown
  gender?: unknown
  isPriceVariable?: unknown
}

/**
 * Structures a pasted menu.
 *
 * Everything the model returns is treated as untrusted: types are checked, the
 * shape is checked, and anything that does not survive is dropped with a note
 * rather than coerced into something plausible.
 */
export async function draftFromText(text: string): Promise<MenuDraft> {
  const trimmed = text.trim()
  if (trimmed.length < 10) {
    throw new AppError('VALIDATION_FAILED', 'Paste your menu into the box first.')
  }

  let reply: string
  try {
    const response = await getClient().messages.create({
      model: env.LLM_MODEL,
      /* A long menu is a long array. 8k output covers roughly 200 services. */
      max_tokens: 8000,
      system: SYSTEM,
      messages: [{ role: 'user', content: trimmed }],
    })

    reply = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim()
  } catch (err) {
    if (err instanceof AppError) throw err
    logger.warn({ err }, 'menu extraction failed')
    throw new AppError(
      'BUSINESS_RULE',
      'The menu could not be read. Try again, or use the spreadsheet template.',
    )
  }

  const parsed = parseArray(reply)
  const issues: string[] = [
    'Read from your pasted text automatically. Check every price before confirming.',
  ]

  const rows: DraftService[] = []
  for (const item of parsed) {
    const name = typeof item.name === 'string' ? item.name.trim() : ''
    if (!name) continue

    const priceNumber = typeof item.price === 'number' ? item.price : Number(item.price)
    const validPrice = Number.isFinite(priceNumber) && priceNumber > 0

    rows.push({
      category: typeof item.category === 'string' && item.category.trim()
        ? item.category.trim()
        : 'Services',
      name,
      price: validPrice ? priceNumber.toFixed(2) : '',
      gender: item.gender === 'male' || item.gender === 'female' ? item.gender : 'unisex',
      isPriceVariable: item.isPriceVariable === true,
      warning: validPrice ? undefined : 'No price found. Type it in.',
    })
  }

  if (rows.length === 0) {
    throw new AppError(
      'BUSINESS_RULE',
      'No services could be read from that text. Check what you pasted, or use the spreadsheet template.',
    )
  }

  return withDuplicateWarnings({ rows, issues })
}

/**
 * Pulls the array out of whatever the model actually returned.
 *
 * It is told to return bare JSON, and mostly does. Tolerating a markdown fence
 * or a stray sentence around it costs four lines and saves a failure that would
 * look like a bug to whoever is onboarding a salon.
 */
function parseArray(reply: string): RawService[] {
  const candidates = [
    reply,
    reply.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim(),
  ]

  const start = reply.indexOf('[')
  const end = reply.lastIndexOf(']')
  if (start >= 0 && end > start) candidates.push(reply.slice(start, end + 1))

  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate)
      if (Array.isArray(value)) return value as RawService[]
    } catch {
      // Try the next shape.
    }
  }

  throw new AppError(
    'BUSINESS_RULE',
    'The menu could not be read into a list. Try again, or use the spreadsheet template.',
  )
}
