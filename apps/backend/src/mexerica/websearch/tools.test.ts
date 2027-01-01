import { describe, expect, test } from 'bun:test'

import { createInMemoryWebSearchBudget } from './budget'
import { createWebSearchEngine } from './engine'
import { WEB_OUTSIDE_WARNING } from './sanitize'
import { webSearchToolModule } from './tools'

import type { MexericaWebsearchSettings } from '@/config/mexerica-websearch'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx: PreviewToolContext = {
  userId: 'user-1',
  teamId: 'team-1',
  sessionId: 'session-1',
  turnKey: 'turn-1',
  locale: 'en',
}

const TEST_PUBLIC_IP = ['93', '184', '216', '34'].join('.')

function makeConfig(enabled: boolean): MexericaWebsearchSettings {
  return {
    enabled,
    turnCapUsd: 0.02,
    taskCapUsd: 0.1,
    maxCallsPerTurn: 8,
    timeoutMs: 5000,
    maxResponseBytes: 1_048_576,
    blockedDomains: [],
    allowedDomains: [],
    enabledRecipes: ['exa-public', 'direct-html', 'hn-algolia'],
    paidFallback: false,
    keys: {},
  }
}

describe('webSearchToolModule', () => {
  test('returns empty module when disabled', () => {
    const mod = webSearchToolModule(ctx, { config: makeConfig(false) })

    expect(mod.definitions).toEqual([])
    expect(mod.handlers(ctx)).toEqual({})
  })

  test('registers web_search, web_fetch, and social_search, validates strict inputs, and returns untrusted warning', async () => {
    const engine = createWebSearchEngine({
      config: makeConfig(true),
      budget: createInMemoryWebSearchBudget(),
      resolveTarget: (raw) =>
        Promise.resolve({
          hostname: new URL(raw).hostname,
          address: TEST_PUBLIC_IP,
          family: 4 as const,
        }),
      meter: () => Promise.resolve(),
      fetchFn: (url) => {
        const host = new URL(url).hostname

        if (host === 'hn.algolia.com') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                hits: [
                  {
                    title: 'HN Post',
                    url: 'https://news.ycombinator.com',
                    story_text: 'Discussion',
                  },
                ],
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            ),
          )
        }
        if (host === 'mcp.exa.ai') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                jsonrpc: '2.0',
                id: '1',
                result: {
                  content: [
                    { type: 'text', text: 'Title: Hit\nURL: https://example.org\nText: Body' },
                  ],
                },
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            ),
          )
        }

        return Promise.resolve(
          new Response('<html><title>Hi</title><body><p>Hello</p></body></html>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          }),
        )
      },
    })

    const mod = webSearchToolModule(ctx, { config: makeConfig(true), engine })
    const names = mod.definitions.map((d) => (d as { name: string }).name)

    expect(names).toEqual(['web_search', 'web_fetch', 'social_search'])
    const handlers = mod.handlers(ctx)

    // Rejects unknown fields via .strict()
    const badArgs = await handlers.web_search!({ query: 'hi', extra: true })

    expect(badArgs.isError).toBe(true)

    const searchOut = await handlers.web_search!({ query: 'test' })

    expect(searchOut.isError).toBeUndefined()
    expect(searchOut.structuredContent).toMatchObject({
      note: WEB_OUTSIDE_WARNING,
      provider: 'exa-public',
    })

    const fetchOut = await handlers.web_fetch!({ url: 'https://example.org/doc' })

    expect(fetchOut.isError).toBeUndefined()
    expect(fetchOut.structuredContent).toMatchObject({
      note: WEB_OUTSIDE_WARNING,
      provider: 'direct-html',
    })

    const socialOut = await handlers.social_search!({ platform: 'hn', query: 'ai' })

    expect(socialOut.isError).toBeUndefined()
    expect(socialOut.structuredContent).toMatchObject({
      note: WEB_OUTSIDE_WARNING,
      provider: 'hn-algolia',
    })
  })
})
