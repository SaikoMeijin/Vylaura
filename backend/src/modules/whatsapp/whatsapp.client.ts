import { createHmac, timingSafeEqual } from 'node:crypto'
import { env } from '../../config/env.js'
import { logger } from '../../lib/logger.js'
import { maskPhone, toWhatsAppNumber } from '../../lib/phone.js'

/**
 * Meta WhatsApp Cloud API client - direct, no Interakt or Wati in between.
 *
 * Everything here is written against the real API. Until Meta business
 * verification completes there are no credentials, so `isConfigured()` is
 * false and sends short-circuit into a logged no-op rather than throwing.
 * When the approval lands, three env vars turn it on with no code change.
 *
 * Costs (India, at time of writing): utility ~Rs 0.115, marketing ~Rs 0.86.
 * That asymmetry is why the two categories are kept strictly apart - sending a
 * bill as a marketing template would cost roughly 7x more per message.
 */

const GRAPH_VERSION = 'v21.0'

export type TemplateComponent = {
  type: 'body' | 'header' | 'button'
  parameters: { type: 'text'; text: string }[]
  sub_type?: string
  index?: string
}

export type SendResult =
  | { ok: true; externalId: string }
  | { ok: false; error: string; retryable: boolean }

export function isConfigured(): boolean {
  return Boolean(env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_ACCESS_TOKEN)
}

/**
 * Sends a pre-approved template message.
 *
 * Meta only permits free-form text inside a 24-hour customer service window,
 * which a walk-in salon customer will never have opened. Every message this
 * product sends is therefore a template.
 */
export async function sendTemplate(input: {
  phone: string
  templateName: string
  languageCode?: string
  components?: TemplateComponent[]
}): Promise<SendResult> {
  if (!isConfigured()) {
    // Masked: a log line is not a place for a customer's phone number.
    logger.info(
      { template: input.templateName, phone: maskPhone(input.phone) },
      'WhatsApp not configured - message skipped',
    )
    return { ok: false, error: 'WhatsApp is not configured yet.', retryable: false }
  }

  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`

  const body = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    // Stored as 10 digits; 91 is prepended only at the boundary.
    to: toWhatsAppNumber(input.phone),
    type: 'template',
    template: {
      name: input.templateName,
      language: { code: input.languageCode ?? 'en' },
      ...(input.components ? { components: input.components } : {}),
    },
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    })

    const json = (await res.json()) as {
      messages?: { id: string }[]
      error?: { message?: string; code?: number; error_subcode?: number }
    }

    if (!res.ok || json.error) {
      const message = json.error?.message ?? `HTTP ${res.status}`
      // 4xx other than 429 means the request itself is wrong - retrying an
      // invalid template name forever just burns the queue.
      const retryable = res.status === 429 || res.status >= 500
      logger.warn({ status: res.status, error: json.error }, 'WhatsApp send failed')
      return { ok: false, error: message, retryable }
    }

    const externalId = json.messages?.[0]?.id
    if (!externalId) {
      return { ok: false, error: 'Meta accepted the message but returned no id.', retryable: true }
    }

    return { ok: true, externalId }
  } catch (err) {
    // Network error or timeout - worth another attempt.
    logger.warn({ err }, 'WhatsApp request failed')
    return { ok: false, error: String(err), retryable: true }
  }
}

/**
 * Verifies Meta's webhook handshake.
 *
 * Meta calls this once with a challenge when you register the callback URL;
 * echoing the challenge back proves you own the endpoint.
 */
export function verifyWebhook(query: {
  'hub.mode'?: string
  'hub.verify_token'?: string
  'hub.challenge'?: string
}): string | null {
  if (
    query['hub.mode'] === 'subscribe' &&
    query['hub.verify_token'] === env.WHATSAPP_WEBHOOK_VERIFY_TOKEN &&
    env.WHATSAPP_WEBHOOK_VERIFY_TOKEN
  ) {
    return query['hub.challenge'] ?? null
  }
  return null
}

/**
 * Verifies Meta's HMAC over the raw request body.
 *
 * THE WEBHOOK IS THE ONE UNAUTHENTICATED WRITE IN THIS API. Meta cannot present
 * a Supabase token, so the only thing standing between the endpoint and a
 * stranger posting fabricated delivery statuses is this signature.
 *
 * FAILS CLOSED. With no app secret configured nothing is accepted - which is
 * the right answer while WhatsApp is inert, and stops the endpoint quietly
 * becoming writable the day it is exposed.
 *
 * Compared with timingSafeEqual so the check cannot be narrowed down a byte at
 * a time by measuring how long it takes to fail.
 */
export function verifySignature(rawBody: Buffer | undefined, header: string | undefined): boolean {
  if (!env.WHATSAPP_APP_SECRET) {
    logger.warn('webhook rejected: WHATSAPP_APP_SECRET is not set')
    return false
  }
  if (!rawBody || !header) return false

  const [algorithm, provided] = header.split('=')
  if (algorithm !== 'sha256' || !provided) return false

  const expected = createHmac('sha256', env.WHATSAPP_APP_SECRET)
    .update(rawBody)
    .digest('hex')

  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(provided, 'utf8')
  // timingSafeEqual throws on a length mismatch, which is itself a leak, so
  // the lengths are compared first and in a way that always runs the same way.
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

export type StatusUpdate = {
  externalId: string
  status: 'sent' | 'delivered' | 'read' | 'failed'
  errorMessage?: string
}

/** Flattens Meta's deeply nested status webhook into something usable. */
export function parseStatusWebhook(payload: unknown): StatusUpdate[] {
  const out: StatusUpdate[] = []
  const body = payload as {
    entry?: { changes?: { value?: { statuses?: {
      id?: string
      status?: string
      errors?: { title?: string; message?: string }[]
    }[] } }[] }[]
  }

  for (const entry of body?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      for (const s of change.value?.statuses ?? []) {
        if (!s.id || !s.status) continue
        if (!['sent', 'delivered', 'read', 'failed'].includes(s.status)) continue
        out.push({
          externalId: s.id,
          status: s.status as StatusUpdate['status'],
          errorMessage: s.errors?.[0]?.message ?? s.errors?.[0]?.title,
        })
      }
    }
  }

  return out
}

/** One inbound message from a customer, reduced to what we act on. */
export type InboundMessage = {
  from: string
  text: string
  /**
   * Meta's id for the message this one REPLIES to, when there is one: always
   * for a quick-reply button, and for a typed message only when the customer
   * swiped to reply. Absent otherwise.
   */
  contextId?: string
}

/**
 * Inbound messages, which the delivery-status parser above deliberately ignores.
 *
 * Meta sends both shapes to the same webhook: `value.statuses` for receipts and
 * `value.messages` for things a customer actually typed. Only the first was ever
 * read, so a customer replying STOP was received, acknowledged with a 200, and
 * discarded - which is the pattern of blocks that gets a business number
 * restricted.
 *
 * Text and quick-reply button payloads both land here. A quick reply sends its
 * label as the message body, so the "Stop promotions" button on the marketing
 * template arrives through this path too.
 */
export function parseInboundMessages(payload: unknown): InboundMessage[] {
  const out: InboundMessage[] = []
  const body = payload as {
    entry?: { changes?: { value?: { messages?: {
      from?: string
      type?: string
      text?: { body?: string }
      button?: { text?: string; payload?: string }
      interactive?: { button_reply?: { title?: string } }
      context?: { id?: string }
    }[] } }[] }[]
  }

  for (const entry of body?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      for (const m of change.value?.messages ?? []) {
        if (!m.from) continue
        const text = m.text?.body
          ?? m.button?.text
          ?? m.button?.payload
          ?? m.interactive?.button_reply?.title
        if (!text) continue
        out.push(m.context?.id
          ? { from: m.from, text, contextId: m.context.id }
          : { from: m.from, text })
      }
    }
  }

  return out
}

/**
 * Whether a customer has asked to be left alone.
 *
 * Matches the WHOLE message rather than searching inside it. A substring test
 * would read "please don't stop sending me offers" as an opt-out, and silently
 * unsubscribing somebody who said the opposite is worse than missing one.
 */
const STOP_WORDS = new Set([
  'stop',
  'stop promotions',
  'unsubscribe',
  'opt out',
  'optout',
  'cancel',
])

export function isStopRequest(text: string): boolean {
  const normalised = text
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return STOP_WORDS.has(normalised)
}
