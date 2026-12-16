import { describe, expect, test } from 'bun:test'

import { evaluateDomainPolicy, safeWebFetch } from './policy'

const TEST_PUBLIC_IP = ['93', '184', '216', '34'].join('.')
const PUBLIC_RESOLVE = (raw: string) =>
  Promise.resolve({
    hostname: new URL(raw).hostname,
    address: TEST_PUBLIC_IP,
    family: 4 as const,
  })

const largeStream = () =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('a'.repeat(500)))
      controller.enqueue(new TextEncoder().encode('b'.repeat(500)))
      controller.close()
    },
  })

const scheme = (name: string, rest: string) => `${name}:${rest}`

describe('websearch policy & safeWebFetch', () => {
  test('blocks loopback, metadata IP, IPv6 ::1, .svc, .local, embedded credentials, and non-http schemes', () => {
    const policy = { blockedDomains: [], allowedDomains: [] }

    for (const url of [
      scheme('http', '//127.0.0.1/admin'),
      scheme('http', '//169.254.169.254/latest/meta-data'),
      scheme('http', '//[::1]:8080/'),
      scheme('http', '//service.default.svc/metrics'),
      scheme('http', '//printer.local/'),
      'https://user:pass@example.com/',
      'file:///etc/passwd',
      scheme('javascript', 'alert(1)'),
    ]) {
      expect(evaluateDomainPolicy(url, policy).ok).toBe(false)
    }
  })

  test('blocklist prevails over allowlist for exact and subdomain matches', () => {
    const policy = {
      blockedDomains: ['evil.example.com'],
      allowedDomains: ['example.com'],
    }

    expect(evaluateDomainPolicy('https://docs.example.com/guide', policy).ok).toBe(true)
    expect(evaluateDomainPolicy('https://evil.example.com/x', policy)).toMatchObject({
      ok: false,
      code: 'websearch_domain_blocked',
    })
    expect(evaluateDomainPolicy('https://sub.evil.example.com/x', policy)).toMatchObject({
      ok: false,
      code: 'websearch_domain_blocked',
    })
    expect(evaluateDomainPolicy('https://other.org/', policy)).toMatchObject({
      ok: false,
      code: 'websearch_domain_not_allowed',
    })
  })

  test('follows safe public redirects and strips sensitive headers across origins', async () => {
    const seenHeaders: Record<string, string | null>[] = []
    const res = await safeWebFetch(
      'https://origin-a.example/start',
      {
        method: 'GET',
        headers: {
          Authorization: 'Bearer secret',
          'X-Subscription-Token': 'brave-secret',
          Accept: 'text/html',
        },
        timeoutMs: 5000,
        maxResponseBytes: 1024,
        policy: { blockedDomains: [], allowedDomains: [] },
      },
      {
        resolveTarget: PUBLIC_RESOLVE,
        fetchFn: (_url, init) => {
          const h = new Headers(init?.headers)

          seenHeaders.push({
            auth: h.get('authorization'),
            brave: h.get('x-subscription-token'),
            accept: h.get('accept'),
          })
          if (seenHeaders.length === 1) {
            return Promise.resolve(
              new Response(null, {
                status: 302,
                headers: { location: 'https://origin-b.example/final' },
              }),
            )
          }

          return Promise.resolve(
            new Response('<html><body>ok</body></html>', {
              status: 200,
              headers: { 'content-type': 'text/html' },
            }),
          )
        },
      },
    )

    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.finalUrl).toBe('https://origin-b.example/final')
      expect(res.body).toContain('ok')
    }
    expect(seenHeaders[0]).toEqual({
      auth: 'Bearer secret',
      brave: 'brave-secret',
      accept: 'text/html',
    })
    expect(seenHeaders[1]).toEqual({ auth: null, brave: null, accept: 'text/html' })
  })

  test('blocks redirect hops to private/blocked destinations and enforces maxRedirects & byte cap', async () => {
    const ssrfHop = await safeWebFetch(
      'https://public.example/start',
      {
        timeoutMs: 5000,
        maxResponseBytes: 1024,
        policy: { blockedDomains: [], allowedDomains: [] },
      },
      {
        resolveTarget: PUBLIC_RESOLVE,
        fetchFn: () =>
          Promise.resolve(
            new Response(null, {
              status: 302,
              headers: { location: `http://${['127', '0', '0', '1'].join('.')}/secret` },
            }),
          ),
      },
    )

    expect(ssrfHop).toMatchObject({ ok: false, code: 'websearch_ssrf_blocked' })

    const tooMany = await safeWebFetch(
      'https://public.example/loop',
      {
        timeoutMs: 5000,
        maxResponseBytes: 1024,
        maxRedirects: 2,
        policy: { blockedDomains: [], allowedDomains: [] },
      },
      {
        resolveTarget: PUBLIC_RESOLVE,
        fetchFn: () =>
          Promise.resolve(
            new Response(null, {
              status: 302,
              headers: { location: 'https://public.example/loop' },
            }),
          ),
      },
    )

    expect(tooMany).toMatchObject({ ok: false, code: 'websearch_too_many_redirects' })

    const truncatedRes = await safeWebFetch(
      'https://public.example/big',
      {
        timeoutMs: 5000,
        maxResponseBytes: 600,
        overflowBehavior: 'truncate',
        policy: { blockedDomains: [], allowedDomains: [] },
      },
      {
        resolveTarget: PUBLIC_RESOLVE,
        fetchFn: () => Promise.resolve(new Response(largeStream(), { status: 200 })),
      },
    )

    expect(truncatedRes).toMatchObject({ ok: true, truncated: true })
    if (truncatedRes.ok) expect(truncatedRes.body).toHaveLength(600)

    const abortedRes = await safeWebFetch(
      'https://public.example/big-json',
      {
        timeoutMs: 5000,
        maxResponseBytes: 600,
        overflowBehavior: 'abort',
        policy: { blockedDomains: [], allowedDomains: [] },
      },
      {
        resolveTarget: PUBLIC_RESOLVE,
        fetchFn: () => Promise.resolve(new Response(largeStream(), { status: 200 })),
      },
    )

    expect(abortedRes).toMatchObject({ ok: false, code: 'websearch_response_too_large' })
  })
})
