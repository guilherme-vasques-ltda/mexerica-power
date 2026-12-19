import { beforeEach, describe, expect, test } from 'bun:test'

import { clearLinkPreviews, fetchLinkPreview, LINK_FETCH, linkPreview } from './link-unfurl'

import type { HostLookup, PinnedRequestInput } from '@/lib/net/safe-outbound'
import type { LookupAddress } from 'node:dns'

const PUBLIC = '93.184.216.34'
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const PAGE = `<!doctype html><html><head>
<title>Fallback title</title>
<meta property="og:title" content="Guia de entregas &amp; prazos">
<meta name="description" content="Como calcular o prazo">
<meta property="og:site_name" content="Loja Exemplo">
<meta property="og:image" content="/capa.png">
</head><body>corpo</body></html>`

type Route = {
  status?: number
  headers?: Record<string, string>
  body?: string | Uint8Array | null
}

function site(routes: Record<string, Route>, addresses: Record<string, LookupAddress[]> = {}) {
  const calls: PinnedRequestInput[] = []
  const lookup: HostLookup = (host) =>
    Promise.resolve(addresses[host] ?? [{ address: PUBLIC, family: 4 }])
  const request = (input: PinnedRequestInput) => {
    calls.push(input)
    const route = routes[input.url.href]

    return Promise.resolve(
      route
        ? new Response(route.body ?? null, { status: route.status ?? 200, headers: route.headers })
        : new Response('missing', { status: 404 }),
    )
  }

  return { calls, deps: { lookup, request } }
}

const html = (body: string, extra: Record<string, string> = {}): Route => ({
  headers: { 'content-type': 'text/html; charset=utf-8', ...extra },
  body,
})

beforeEach(() => clearLinkPreviews())

describe('link previews: where the server may go', () => {
  test('private, loopback, metadata and local hosts are refused before any request', async () => {
    const { calls, deps } = site({})

    for (const url of [
      'https://127.0.0.1/',
      'https://10.0.0.5/',
      'https://169.254.169.254/latest/meta-data/',
      'https://localhost/',
      'https://printer.local/',
      'https://[::1]/',
      'https://[fd00::1]/',
      'https://[::ffff:127.0.0.1]/',
      'http://example.com/',
      'https://example.com:8443/',
      'https://user:pass@example.com/',
    ]) {
      expect(await fetchLinkPreview(url, deps)).toBeNull()
    }
    expect(calls).toHaveLength(0)
  })

  test('a name that resolves to a private address, IPv4 or IPv6, is refused', async () => {
    const { calls, deps } = site(
      {},
      {
        'intranet.example.com': [{ address: '10.1.2.3', family: 4 }],
        'v6.example.com': [{ address: 'fc00::5', family: 6 }],
        'mixed.example.com': [
          { address: PUBLIC, family: 4 },
          { address: '127.0.0.1', family: 4 },
        ],
      },
    )

    for (const host of ['intranet', 'v6', 'mixed']) {
      expect(await fetchLinkPreview(`https://${host}.example.com/`, deps)).toBeNull()
    }
    expect(calls).toHaveLength(0)
  })

  test('the request is pinned to the address that was checked (no second resolution)', async () => {
    const { calls, deps } = site({ 'https://example.com/': html(PAGE) })

    await fetchLinkPreview('https://example.com/', deps)
    expect(calls[0]?.target).toEqual({ hostname: 'example.com', address: PUBLIC, family: 4 })
    expect(calls[0]?.headers.get('cookie')).toBeNull()
    expect(calls[0]?.headers.get('user-agent')).toBe(LINK_FETCH.userAgent)
  })

  test('a redirect to a private address or to http is refused', async () => {
    const { calls, deps } = site({
      'https://example.com/a': { status: 302, headers: { location: 'https://169.254.169.254/' } },
      'https://example.com/b': { status: 301, headers: { location: 'http://example.com/' } },
    })

    expect(await fetchLinkPreview('https://example.com/a', deps)).toBeNull()
    expect(await fetchLinkPreview('https://example.com/b', deps)).toBeNull()
    expect(calls.map((call) => call.url.href)).toEqual([
      'https://example.com/a',
      'https://example.com/b',
    ])
  })

  test('redirects are followed three times at most', async () => {
    const hop = (to: string): Route => ({ status: 302, headers: { location: to } })
    const { calls, deps } = site({
      'https://example.com/1': hop('/2'),
      'https://example.com/2': hop('/3'),
      'https://example.com/3': hop('/4'),
      'https://example.com/4': html(PAGE),
      'https://example.com/r1': hop('/r2'),
      'https://example.com/r2': hop('/r3'),
      'https://example.com/r3': hop('/r4'),
      'https://example.com/r4': hop('/r5'),
      'https://example.com/r5': html(PAGE),
    })

    expect((await fetchLinkPreview('https://example.com/1', deps))?.title).toBe(
      'Guia de entregas & prazos',
    )
    expect(await fetchLinkPreview('https://example.com/r1', deps)).toBeNull()
    expect(calls.some((call) => call.url.pathname === '/r5')).toBe(false)
  })
})

describe('link previews: what the server reads', () => {
  test('a 50 MB page is not downloaded whole', async () => {
    let sent = 0
    const chunk = new Uint8Array(64 * 1024).fill(0x20)
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent >= 50 * 1024 * 1024) return controller.close()
        sent += chunk.byteLength
        controller.enqueue(chunk)
      },
    })
    const { deps } = site({ 'https://example.com/': html('') })

    deps.request = () =>
      Promise.resolve(new Response(body, { headers: { 'content-type': 'text/html' } }))
    await fetchLinkPreview('https://example.com/', deps)
    expect(sent).toBeLessThanOrEqual(LINK_FETCH.maxPageBytes + 3 * chunk.byteLength)
  })

  test('only HTML is read', async () => {
    const { deps } = site({
      'https://example.com/file.pdf': {
        headers: { 'content-type': 'application/pdf' },
        body: '%PDF',
      },
    })

    expect(await fetchLinkPreview('https://example.com/file.pdf', deps)).toBeNull()
  })

  test('the image is fetched by the server, checked, and returned inline', async () => {
    const { deps } = site({
      'https://example.com/': html(PAGE),
      'https://example.com/capa.png': { headers: { 'content-type': 'image/png' }, body: PNG },
    })
    const preview = await fetchLinkPreview('https://example.com/', deps)

    expect(preview).toEqual({
      url: 'https://example.com/',
      title: 'Guia de entregas & prazos',
      description: 'Como calcular o prazo',
      siteName: 'Loja Exemplo',
      image: `data:image/png;base64,${Buffer.from(PNG).toString('base64')}`,
    })
  })

  test('an image that is SVG, too big, or not what it says is dropped, the rest kept', async () => {
    for (const image of [
      { headers: { 'content-type': 'image/svg+xml' }, body: '<svg/>' },
      { headers: { 'content-type': 'image/png' }, body: '<html>not a png</html>' },
      {
        headers: { 'content-type': 'image/png' },
        body: new Uint8Array(LINK_FETCH.maxImageBytes + 1).fill(0x89),
      },
    ]) {
      clearLinkPreviews()
      const { deps } = site({
        'https://example.com/': html(PAGE),
        'https://example.com/capa.png': image,
      })
      const preview = await fetchLinkPreview('https://example.com/', deps)

      expect(preview?.title).toBe('Guia de entregas & prazos')
      expect(preview?.image).toBeUndefined()
    }
  })

  test('a preview is kept, and so is a failure, without asking the site again', async () => {
    const { calls, deps } = site({ 'https://example.com/': html(PAGE) })

    await linkPreview('https://example.com/', deps)
    await linkPreview('https://example.com/', deps)
    await linkPreview('https://gone.example.com/', deps)
    await linkPreview('https://gone.example.com/', deps)
    expect(calls.map((call) => call.url.href)).toEqual([
      'https://example.com/',
      'https://example.com/capa.png',
      'https://gone.example.com/',
    ])
  })
})
