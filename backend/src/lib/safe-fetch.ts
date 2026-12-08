import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { request as httpsRequest } from 'node:https'

/**
 * Fetching a URL somebody else chose, without letting them reach inside the
 * network.
 *
 * THE ATTACK THIS EXISTS TO STOP.
 *
 * An Owner sets their branch logo to any URL they like, and the server fetches
 * it to draw on the invoice PDF. Point it at http://169.254.169.254/ and the
 * server obligingly retrieves the cloud instance's metadata - which on most
 * providers includes credentials - and renders whatever came back into a PDF
 * the same Owner can then download. Point it at http://localhost:6543 and it
 * becomes a probe of everything the container can reach.
 *
 * That is server-side request forgery, and the fix is not a URL blocklist.
 * A hostname resolves to an address, so the address is what has to be checked,
 * and it has to be checked AFTER resolution.
 *
 * DNS REBINDING IS NOW CLOSED TOO, and the way it is closed is the reason this
 * does not use fetch().
 *
 * Checking the address and then calling fetch(url) resolves the name TWICE, and
 * a hostile resolver can answer differently the second time: a public address
 * for the check, 169.254.169.254 for the connection. The gap is small and
 * entirely winnable by whoever controls the DNS.
 *
 * So the connection is made to the ADDRESS THAT WAS CHECKED, and the hostname
 * travels as the Host header and as the TLS servername. There is no second
 * resolution to poison. Certificate validation is unaffected: it verifies
 * against `servername`, which is the real hostname, so pinning the address does
 * not weaken TLS.
 *
 * Done with node:https rather than an undici agent because that would mean
 * adding a dependency to the request path of a payments system, which is a
 * supply-chain decision rather than a convenience. See the same reasoning in
 * middleware/rate-limit.ts.
 */

/** Ranges that are never a legitimate place to fetch a customer's logo from. */
function isBlockedAddress(address: string): boolean {
  const version = isIP(address)

  if (version === 4) {
    const parts = address.split('.').map(Number)
    const [a, b] = parts as [number, number, number, number]
    if (a === 0) return true                       // this network
    if (a === 10) return true                      // private
    if (a === 127) return true                     // loopback
    if (a === 169 && b === 254) return true        // link-local, incl. metadata
    if (a === 172 && b >= 16 && b <= 31) return true // private
    if (a === 192 && b === 168) return true        // private
    if (a === 100 && b >= 64 && b <= 127) return true // carrier-grade NAT
    if (a >= 224) return true                      // multicast and reserved
    return false
  }

  if (version === 6) {
    const lower = address.toLowerCase()
    if (lower === '::1' || lower === '::') return true          // loopback, unspecified
    if (lower.startsWith('fe80')) return true                   // link-local
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true // unique local
    // ::ffff:127.0.0.1 and friends - an IPv4 address wearing a v6 hat.
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
    if (mapped) return isBlockedAddress(mapped[1]!)
    return false
  }

  // Not an address we can reason about, so not one we will fetch.
  return true
}

export type SafeFetchResult =
  | { ok: true; body: Buffer; contentType: string | null }
  | { ok: false; reason: string }

/**
 * Fetches a URL that came from user input.
 *
 * Never throws: a broken or hostile logo host must cost the customer a logo,
 * not their receipt.
 */
export async function safeFetch(
  raw: string,
  options: { maxBytes: number; timeoutMs?: number; allowedContentTypes?: string[] },
): Promise<SafeFetchResult> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { ok: false, reason: 'not a valid URL' }
  }

  /*
   * https only. Plain http would let anything on the path between here and the
   * host swap the image, and there is no reason a public logo needs it.
   */
  if (url.protocol !== 'https:') {
    return { ok: false, reason: 'only https URLs are fetched' }
  }

  // Credentials in a URL are never needed for a public asset and are a common
  // way of smuggling a different host past a naive parser.
  if (url.username || url.password) {
    return { ok: false, reason: 'URLs with credentials are refused' }
  }

  const host = url.hostname.replace(/^\[|\]$/g, '')

  let addresses: string[]
  if (isIP(host)) {
    addresses = [host]
  } else {
    try {
      const resolved = await lookup(host, { all: true })
      addresses = resolved.map((r) => r.address)
    } catch {
      return { ok: false, reason: 'host could not be resolved' }
    }
  }

  if (addresses.length === 0) {
    return { ok: false, reason: 'host resolved to nothing' }
  }

  // EVERY address, not just the first. A host that answers with one public and
  // one private address would otherwise walk straight through.
  if (addresses.some(isBlockedAddress)) {
    return { ok: false, reason: 'host resolves to a private or reserved address' }
  }

  /*
   * Pinned to the address that was just checked. `url.hostname` is used only
   * for the Host header and for TLS, never for resolution.
   */
  return pinnedGet(url, addresses[0]!, options)
}

/**
 * One HTTPS GET to a specific address, with the size cap enforced while the
 * body streams rather than after it has all arrived.
 *
 * Never throws, like everything else here: a broken or hostile logo host must
 * cost the customer a logo, not their receipt.
 */
function pinnedGet(
  url: URL,
  address: string,
  options: { maxBytes: number; timeoutMs?: number; allowedContentTypes?: string[] },
): Promise<SafeFetchResult> {
  return new Promise((resolve) => {
    let settled = false
    const done = (result: SafeFetchResult) => {
      if (settled) return
      settled = true
      resolve(result)
    }

    const req = httpsRequest(
      {
        /*
         * `hostname`, not `host`. `host` may carry a port and Node parses it,
         * which mangles a bare IPv6 address; `hostname` never does.
         */
        hostname: address,
        port: url.port ? Number(url.port) : 443,
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        /*
         * The hostname, not the address. SNI and certificate validation both
         * key off this, so a pinned connection still has to present a valid
         * certificate for the name the Owner actually asked for.
         */
        servername: url.hostname,
        headers: { Host: url.hostname, Accept: '*/*' },
        timeout: options.timeoutMs ?? 3_000,
      },
      (res) => {
        const status = res.statusCode ?? 0

        /*
         * A redirect is a second URL nobody checked, so it is refused outright
         * rather than followed into the network. node:https does not follow
         * them, which is the behaviour wanted here.
         */
        if (status >= 300 && status < 400) {
          res.destroy()
          return done({ ok: false, reason: 'host redirected, which is not followed' })
        }
        if (status < 200 || status >= 300) {
          res.destroy()
          return done({ ok: false, reason: `host returned ${status}` })
        }

        const rawType = res.headers['content-type']
        const contentType = Array.isArray(rawType) ? (rawType[0] ?? null) : (rawType ?? null)

        if (options.allowedContentTypes) {
          const type = (contentType ?? '').split(';')[0]!.trim().toLowerCase()
          if (!options.allowedContentTypes.includes(type)) {
            res.destroy()
            return done({ ok: false, reason: `unexpected content type ${type || 'none'}` })
          }
        }

        // Declared length first, so an enormous file is refused before a byte
        // of it is read.
        const declared = Number(res.headers['content-length'] ?? '0')
        if (declared > options.maxBytes) {
          res.destroy()
          return done({ ok: false, reason: 'file is too large' })
        }

        const chunks: Buffer[] = []
        let size = 0

        res.on('data', (chunk: Buffer) => {
          size += chunk.byteLength
          /*
           * Enforced DURING the stream. A host that lies about content-length,
           * or omits it, would otherwise get to send as much as it liked before
           * anybody measured it.
           */
          if (size > options.maxBytes) {
            res.destroy()
            return done({ ok: false, reason: 'file is too large' })
          }
          chunks.push(chunk)
        })
        res.on('end', () => done({ ok: true, body: Buffer.concat(chunks), contentType }))
        res.on('error', () => done({ ok: false, reason: 'request failed' }))
      },
    )

    req.on('timeout', () => {
      req.destroy()
      done({ ok: false, reason: 'host timed out' })
    })
    req.on('error', () => done({ ok: false, reason: 'request failed' }))
    req.end()
  })
}

/** Exported for the tests, which check the ranges and the pinning directly. */
export const __testing = { isBlockedAddress, pinnedGet }
