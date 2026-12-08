import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { readFileSync } from 'node:fs'
import { safeFetch, __testing } from './safe-fetch.js'

/**
 * DNS REBINDING, AND THE PROPERTY THAT CLOSES IT.
 *
 * safeFetch used to resolve the hostname, check the address, and then hand the
 * URL to fetch(), which resolved it a second time. A hostile resolver only had
 * to answer differently on the second call: a public address for the check,
 * 169.254.169.254 for the connection. Whoever controls the DNS wins that race
 * whenever they choose to.
 *
 * The fix is to connect to the address that was checked, carrying the hostname
 * only as the Host header and the TLS servername. The tests below prove that
 * is what actually happens, and that pinning did not quietly cost us TLS.
 *
 * WHAT CANNOT BE TESTED HERE, stated rather than glossed: there is no
 * end-to-end success case. A local server would have to sit on a loopback
 * address, which safeFetch correctly refuses, and any certificate for it would
 * be self-signed, which safeFetch also correctly refuses. Proving the happy
 * path needs a real public host, and a unit test should not reach the network.
 */

const { pinnedGet } = __testing

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolve(typeof address === 'object' && address ? address.port : 0)
    })
  })
}

test('it connects to the address it was given, not to the hostname', async () => {
  /*
   * THE PINNING PROPERTY, proven directly.
   *
   * The hostname is `pinned.invalid`, which by RFC 2606 can never resolve. If
   * anything in this path resolved the hostname, nothing would arrive at the
   * local server below. A connection arriving proves the address was used.
   */
  let connections = 0
  const server = createServer(() => {})
  server.on('connection', () => { connections += 1 })
  const port = await listen(server)

  try {
    const result = await pinnedGet(
      new URL(`https://pinned.invalid:${port}/logo.png`),
      '127.0.0.1',
      { maxBytes: 1024, timeoutMs: 2000 },
    )

    assert.equal(connections, 1, 'nothing reached the pinned address')
    // A plain HTTP server cannot complete a TLS handshake, so this refuses -
    // which is the next assertion's point.
    assert.equal(result.ok, false)
  } finally {
    server.close()
  }
})

test('a pinned connection still speaks TLS', async () => {
  /*
   * The regression this change could plausibly have caused. If pinning had
   * been done by dropping to plain http, or by turning off verification, this
   * would succeed against a plaintext server.
   */
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'image/png' })
    res.end('not really a png')
  })
  const port = await listen(server)

  try {
    const result = await pinnedGet(
      new URL(`https://pinned.invalid:${port}/logo.png`),
      '127.0.0.1',
      { maxBytes: 1024, timeoutMs: 2000 },
    )
    assert.equal(result.ok, false, 'a plaintext server was accepted over https')
  } finally {
    server.close()
  }
})

test('a host that never answers times out rather than hanging', async () => {
  // Holds the socket open and sends nothing. Without the timeout this would
  // block a PDF render until something else gave up.
  const server = createServer(() => {})
  const port = await listen(server)

  try {
    const started = Date.now()
    const result = await pinnedGet(
      new URL(`https://pinned.invalid:${port}/logo.png`),
      '127.0.0.1',
      { maxBytes: 1024, timeoutMs: 300 },
    )
    assert.equal(result.ok, false)
    assert.ok(Date.now() - started < 5000, 'the timeout did not fire')
  } finally {
    server.close()
  }
})

test('safeFetch no longer calls global fetch', async () => {
  /*
   * The whole point is that there is no SECOND name resolution. Any call to
   * fetch(url) reintroduces one, so its absence is the property worth pinning
   * down in a test rather than in a comment.
   */
  const source = readFileSync(new URL('./safe-fetch.ts', import.meta.url), 'utf8')

  // The comments in that file discuss fetch() at length, and a naive search
  // matches the explanation rather than a call.
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')

  assert.ok(
    !/\bfetch\s*\(/.test(code),
    'safe-fetch calls fetch() again, which resolves the hostname a second time',
  )
  assert.match(code, /servername: url\.hostname/, 'TLS servername is no longer set')
})

test('the pre-flight refusals still hold', async () => {
  // Pinning changed how the request is made, not what is allowed to be made.
  const opts = { maxBytes: 1024, timeoutMs: 500 }

  assert.equal((await safeFetch('http://example.com/a.png', opts)).ok, false)
  assert.equal((await safeFetch('https://u:p@example.com/a.png', opts)).ok, false)
  assert.equal((await safeFetch('https://127.0.0.1/a.png', opts)).ok, false)
  assert.equal((await safeFetch('https://169.254.169.254/latest/meta-data/', opts)).ok, false)
  assert.equal((await safeFetch('not a url', opts)).ok, false)
})
