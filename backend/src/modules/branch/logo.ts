import { randomUUID } from 'node:crypto'
import { env } from '../../config/env.js'
import { AppError } from '../../lib/errors.js'
import { logger } from '../../lib/logger.js'

/**
 * Uploading a salon logo, so an owner does not have to find a public URL.
 *
 * WHY BASE64 JSON RATHER THAN MULTIPART. A multipart parser is another
 * dependency in the request path of a payments system, and the whole feature is
 * one small image. The client reads the file and posts it as a data URL, which
 * the existing JSON pipeline already handles.
 *
 * The URL route stays. An owner who already hosts their logo somewhere should
 * not be made to re-upload it, and a chain with one logo across ten branches is
 * better served by one URL than ten copies.
 */

/** What a browser can actually draw and PDFKit can actually embed. */
const ALLOWED = new Map<string, string>([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/webp', 'webp'],
])

/**
 * 2 MB of decoded image.
 *
 * The logo is drawn about 40 points wide on an invoice. Anything approaching
 * this is a photograph somebody picked by mistake, and refusing it here is
 * kinder than a PDF that takes ten seconds to render.
 */
const MAX_BYTES = 2_000_000

export type DecodedImage = { bytes: Buffer; contentType: string; extension: string }

/**
 * Turns a `data:image/png;base64,...` string into bytes, refusing anything that
 * is not an image we can use.
 *
 * Never trusts the declared type on its own: the magic bytes are checked
 * against it, so a payload claiming to be a PNG while carrying something else
 * is refused rather than stored and later served to a browser.
 */
export function decodeDataUrl(input: string): DecodedImage {
  const match = /^data:([a-z/+.-]+);base64,(.+)$/i.exec(input.trim())
  if (!match) {
    throw new AppError('VALIDATION_FAILED', 'That does not look like an image file.')
  }

  const declared = match[1]!.toLowerCase()
  const extension = ALLOWED.get(declared)
  if (!extension) {
    throw new AppError(
      'VALIDATION_FAILED',
      'Use a PNG, JPG or WebP image.',
    )
  }

  let bytes: Buffer
  try {
    bytes = Buffer.from(match[2]!, 'base64')
  } catch {
    throw new AppError('VALIDATION_FAILED', 'That image could not be read.')
  }

  if (bytes.byteLength === 0) {
    throw new AppError('VALIDATION_FAILED', 'That image is empty.')
  }
  if (bytes.byteLength > MAX_BYTES) {
    throw new AppError(
      'VALIDATION_FAILED',
      `That image is ${Math.round(bytes.byteLength / 100_000) / 10} MB. Use one under 2 MB.`,
    )
  }
  if (!looksLike(bytes, declared)) {
    throw new AppError(
      'VALIDATION_FAILED',
      'That file is not the image type it claims to be.',
    )
  }

  return { bytes, contentType: declared, extension }
}

/** Magic bytes, so the declared content type cannot lie about what this is. */
function looksLike(bytes: Buffer, contentType: string): boolean {
  if (bytes.byteLength < 12) return false

  if (contentType === 'image/png') {
    return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  }
  if (contentType === 'image/jpeg' || contentType === 'image/jpg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  }
  if (contentType === 'image/webp') {
    return bytes.subarray(0, 4).toString('ascii') === 'RIFF'
      && bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  }
  return false
}

/**
 * Stores the image in the public `branding` bucket and returns its URL.
 *
 * PUBLIC ON PURPOSE, and it is the only public bucket in the project. The
 * invoice PDF is rendered on the server, which fetches this URL itself, and a
 * customer's receipt has to be able to show it. A logo is the one asset here
 * that is meant to be seen by people outside the salon.
 *
 * The object name is random, so uploading a new logo never overwrites the old
 * one mid-render and no filename ever discloses a branch name.
 */
export async function uploadLogo(branchId: string, image: DecodedImage): Promise<string> {
  if (!env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new AppError(
      'BUSINESS_RULE',
      'Image upload is not configured on this server. Paste a logo URL instead.',
    )
  }

  const name = `${branchId}/${randomUUID()}.${image.extension}`
  const url = `${env.SUPABASE_URL}/storage/v1/object/branding/${name}`

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': image.contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'x-upsert': 'true',
    },
    body: new Uint8Array(image.bytes),
    signal: AbortSignal.timeout(30_000),
  })

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    logger.error({ status: res.status, body }, 'logo upload failed')
    throw new AppError(
      'BUSINESS_RULE',
      'The image could not be stored. Try again, or paste a logo URL instead.',
    )
  }

  return `${env.SUPABASE_URL}/storage/v1/object/public/branding/${name}`
}

export const __testing = { decodeDataUrl, looksLike, MAX_BYTES }
