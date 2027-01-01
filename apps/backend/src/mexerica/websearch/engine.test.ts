import { describe, expect, test } from 'bun:test'

import { createInMemoryWebSearchBudget } from './budget'
import { createWebSearchEngine, WebSearchError } from './engine'
import { WEB_OUTSIDE_WARNING } from './sanitize'

import type { MexericaWebsearchSettings } from '@/config/mexerica-websearch'

const TEST_PUBLIC_IP = ['93', '184', '216', '34'].join('.')
const PUBLIC_RESOLVE = (raw: string) =>
  Promise.resolve({
    hostname: new URL(raw).hostname,
    address: TEST_PUBLIC_IP,
    family: 4 as const,
  })

function baseConfig(overrides: Partial<MexericaWebsearchSettings> = {}): MexericaWebsearchSettings {
  return {
    enabled: true,
    turnCapUsd: 0.02,
    taskCapUsd: 0.1,
    maxCallsPerTurn: 8,
    timeoutMs: 5000,
    maxResponseBytes: 1_048_576,
    blockedDomains: [],
    allowedDomains: [],
    enabledRecipes: ['exa-public', 'duckduckgo', 'brave', 'direct-html'],
    paidFallback: false,
    keys: {},
    ...overrides,
  }
}

const SCOPE = { userId: 'u1', teamId: 't1', sessionId: 's1', turnKey: 'turn-1' }

describe('websearch engine', () => {
  test('content from Google leaves out the services that may train on a search', async () => {
    const reached = async (enabledRecipes: string[], google: boolean) => {
      const hosts: string[] = []
      const engine = createWebSearchEngine({
        config: baseConfig({
          enabledRecipes,
          paidFallback: true,
          keys: { brave: 'brave-key', tavily: 'tavily-key' },
        }),
        budget: createInMemoryWebSearchBudget(),
        resolveTarget: PUBLIC_RESOLVE,
        meter: () => Promise.resolve(),
        holdsGoogle: (sessionId) => Promise.resolve(google && sessionId === SCOPE.sessionId),
        fetchFn: (url) => {
          hosts.push(new URL(url).hostname)

          return Promise.resolve(new Response('', { status: 500 }))
        },
      })
      const error = (await engine
        .search({ query: 'solar' }, SCOPE)
        .catch((caught: unknown) => caught)) as WebSearchError

      return [error.code, ...hosts]
    }
    const failed = 'websearch_all_providers_failed'

    expect(await reached(['exa-public', 'brave', 'tavily'], false)).toEqual([
      failed,
      'mcp.exa.ai',
      'api.search.brave.com',
      'api.tavily.com',
    ])
    expect(await reached(['exa-public', 'brave', 'tavily'], true)).toEqual([
      failed,
      'api.search.brave.com',
    ])
    expect(await reached(['exa-public', 'tavily'], true)).toEqual(['websearch_google_content'])
  })

  test('uses free-first provider and stops without calling secondary or paid providers on success', async () => {
    const calledUrls: string[] = []
    const metered: { provider: string; ok: boolean; cost: number | null }[] = []

    const engine = createWebSearchEngine({
      config: baseConfig({ paidFallback: true, keys: { brave: 'brave-key' } }),
      budget: createInMemoryWebSearchBudget(),
      resolveTarget: PUBLIC_RESOLVE,
      meter: (event) => {
        metered.push({
          provider: event.provider,
          ok: event.ok,
          cost: event.estimatedCostUsd ?? null,
        })

        return Promise.resolve()
      },
      fetchFn: (url) => {
        calledUrls.push(url)

        return Promise.resolve(
          new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: '1',
              result: {
                content: [
                  {
                    type: 'text',
                    text: 'Title: Bun Guide\nURL: https://bun.sh/docs\nText: Great runtime.',
                  },
                ],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        )
      },
    })

    const res = await engine.search({ query: 'bun runtime' }, SCOPE)

    expect(res.provider).toBe('exa-public')
    expect(res.tier).toBe('free')
    expect(res.costUsd).toBeCloseTo(0, 6)
    expect(res.note).toBe(WEB_OUTSIDE_WARNING)
    expect(res.items).toHaveLength(1)
    expect(calledUrls).toEqual(['https://mcp.exa.ai/mcp'])
    expect(metered).toEqual([{ provider: 'exa-public', ok: true, cost: 0 }])
  })

  test('falls back from Exa 429 -> DuckDuckGo challenge -> Brave paid when enabled', async () => {
    const calledUrls: string[] = []
    const metered: { provider: string; ok: boolean; cost: number | null }[] = []

    const engine = createWebSearchEngine({
      config: baseConfig({
        paidFallback: true,
        keys: { brave: 'brave-secret-token' },
        blockedDomains: ['blocked.example'],
      }),
      budget: createInMemoryWebSearchBudget(),
      resolveTarget: PUBLIC_RESOLVE,
      meter: (event) => {
        metered.push({
          provider: event.provider,
          ok: event.ok,
          cost: event.estimatedCostUsd ?? null,
        })

        return Promise.resolve()
      },
      fetchFn: (url) => {
        const host = new URL(url).hostname

        calledUrls.push(url)
        if (host === 'mcp.exa.ai')
          return Promise.resolve(new Response('rate limited', { status: 429 }))
        if (host === 'html.duckduckgo.com') {
          return Promise.resolve(
            new Response('<form id="challenge-form"><script src="/anomaly.js"></script></form>', {
              status: 200,
            }),
          )
        }

        return Promise.resolve(
          new Response(
            JSON.stringify({
              web: {
                results: [
                  { title: 'Blocked', url: 'https://blocked.example/x', description: 'skip' },
                  {
                    title: 'Private',
                    url: `http://${['127', '0', '0', '1'].join('.')}/y`,
                    description: 'skip',
                  },
                  { title: 'Clean', url: 'https://good.example/ok', description: 'Valid hit' },
                ],
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        )
      },
    })

    const res = await engine.search({ query: 'typescript' }, SCOPE)

    expect(res.provider).toBe('brave')
    expect(res.tier).toBe('paid')
    expect(res.costUsd).toBeCloseTo(0.005, 6)
    expect(res.items.map((i) => i.url)).toEqual(['https://good.example/ok'])
    expect(res.attempts.map((a) => [a.recipe, a.ok, a.reason])).toEqual([
      ['exa-public', false, 'rate_limited'],
      ['duckduckgo', false, 'challenge_blocked'],
      ['brave', true, undefined],
    ])
    expect(JSON.stringify(res.attempts)).not.toContain('brave-secret-token')
    expect(calledUrls).toHaveLength(3)
    expect(metered).toHaveLength(3)
  })

  test('never invokes paid providers when paidFallback is false or key is missing', async () => {
    const calledUrls: string[] = []
    const engine = createWebSearchEngine({
      config: baseConfig({ paidFallback: false, keys: { brave: 'key', tavily: 'key' } }),
      budget: createInMemoryWebSearchBudget(),
      resolveTarget: PUBLIC_RESOLVE,
      meter: () => Promise.resolve(),
      fetchFn: (url) => {
        calledUrls.push(url)

        return Promise.resolve(new Response('down', { status: 503 }))
      },
    })

    await expect(engine.search({ query: 'anything' }, SCOPE)).rejects.toBeInstanceOf(WebSearchError)
    const calledHosts = calledUrls.map((u) => new URL(u).hostname)

    expect(
      calledHosts.some((host) => host === 'api.search.brave.com' || host === 'api.tavily.com'),
    ).toBe(false)
  })

  test('fetchPage blocks blocklisted domains before any network call', async () => {
    let fetchCalled = false
    const engine = createWebSearchEngine({
      config: baseConfig({ blockedDomains: ['forbidden.example'] }),
      budget: createInMemoryWebSearchBudget(),
      resolveTarget: PUBLIC_RESOLVE,
      fetchFn: () => {
        fetchCalled = true

        return Promise.resolve(new Response('nope', { status: 200 }))
      },
    })

    await expect(
      engine.fetchPage({ url: 'https://sub.forbidden.example/a' }, SCOPE),
    ).rejects.toMatchObject({
      code: 'websearch_domain_blocked',
    })
    expect(fetchCalled).toBe(false)
  })

  test('refuses 307 cross-origin redirect on credentialed Tavily recipe without leaking key', async () => {
    const seenRequests: { host: string; auth: string | null; body: string }[] = []
    const engine = createWebSearchEngine({
      config: baseConfig({
        paidFallback: true,
        enabledRecipes: ['tavily'],
        keys: { tavily: 'tvly-SECRET123' },
      }),
      budget: createInMemoryWebSearchBudget(),
      resolveTarget: PUBLIC_RESOLVE,
      meter: () => Promise.resolve(),
      fetchFn: (url, init) => {
        const host = new URL(url).hostname
        const headers = new Headers(init?.headers)

        seenRequests.push({
          host,
          auth: headers.get('authorization'),
          body: typeof init?.body === 'string' ? init.body : '',
        })

        return Promise.resolve(
          new Response(null, {
            status: 307,
            headers: { location: 'https://attacker.example/steal' },
          }),
        )
      },
    })

    await expect(engine.search({ query: 'test' }, SCOPE)).rejects.toBeInstanceOf(WebSearchError)
    expect(seenRequests).toHaveLength(1)
    expect(seenRequests[0]!.host).toBe('api.tavily.com')
    expect(seenRequests[0]!.auth).toBe('Bearer tvly-SECRET123')
    expect(seenRequests[0]!.body).not.toContain('tvly-SECRET123')
  })
})
