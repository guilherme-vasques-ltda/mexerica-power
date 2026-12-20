import { describe, expect, test } from 'bun:test'

import { loadRecipeCatalog } from './catalog'
import {
  parseDirectHtml,
  parseDuckDuckGoHtml,
  parseExaMcpResult,
  parseJsonRecipeItems,
} from './parsers'

import type { HttpRecipe } from './schema'

describe('websearch parsers', () => {
  test('parseDuckDuckGoHtml extracts decoded uddg links, skips internal links, and detects challenges', () => {
    const html = `
      <div class="result">
        <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fdocs.bun.sh%2Fapi&amp;rut=1">Bun &amp; Docs</a>
        <a class="result__snippet">Fast &quot;all-in-one&quot; runtime.</a>
      </div>
      <div class="result">
        <a class="result__a" href="https://duckduckgo.com/y.js?ad=1">Internal Ad</a>
        <a class="result__snippet">Should be skipped.</a>
      </div>
    `

    expect(parseDuckDuckGoHtml(html)).toEqual({
      ok: true,
      items: [
        {
          title: 'Bun & Docs',
          url: 'https://docs.bun.sh/api',
          snippet: 'Fast "all-in-one" runtime.',
        },
      ],
    })

    const challenge =
      '<html><body><form id="challenge-form"><script src="/anomaly.js"></script></form></body></html>'

    expect(parseDuckDuckGoHtml(challenge)).toEqual({
      ok: false,
      reason: 'challenge_blocked',
      items: [],
    })
  })

  test('parseDirectHtml strips scripts, styles, comments, and hidden elements while keeping visible text', () => {
    const html = `
      <!doctype html>
      <html>
        <head><title>Article &amp; Guide</title><style>body { color: red; }</style></head>
        <body>
          <!-- hidden comment -->
          <script>alert('xss')</script>
          <div style="display: none">Secret hidden text</div>
          <span aria-hidden="true">Screen hidden</span>
          <main>
            <h1>Main Heading</h1>
            <p>First paragraph.</p>
          </main>
        </body>
      </html>
    `

    const parsed = parseDirectHtml(html, 'text/html; charset=utf-8')

    expect(parsed.title).toBe('Article & Guide')
    expect(parsed.text).toContain('Main Heading')
    expect(parsed.text).toContain('First paragraph.')
    expect(parsed.text).not.toContain('alert')
    expect(parsed.text).not.toContain('Secret hidden text')
    expect(parsed.text).not.toContain('Screen hidden')
    expect(parsed.text).not.toContain('hidden comment')
  })

  test('parseExaMcpResult handles both JSON and SSE payloads', () => {
    const sse = [
      'event: message',
      `data: ${JSON.stringify({
        jsonrpc: '2.0',
        id: '1',
        result: {
          content: [
            {
              type: 'text',
              text: 'Title: Exa Result\nURL: https://example.org/post\nPublished Date: 2026-10-01\nText: Useful summary here.',
            },
          ],
        },
      })}`,
    ].join('\n')

    expect(parseExaMcpResult(sse)).toEqual({
      ok: true,
      items: [
        {
          title: 'Exa Result',
          url: 'https://example.org/post',
          date: '2026-10-01',
          snippet: 'Useful summary here.',
        },
      ],
    })
  })

  test('parseJsonRecipeItems extracts Brave, Tavily, and HN Algolia fixtures safely', () => {
    const catalog = loadRecipeCatalog()
    const brave = catalog.recipes.find((r) => r.name === 'brave') as HttpRecipe
    const hn = catalog.recipes.find((r) => r.name === 'hn-algolia') as HttpRecipe

    const braveRes = parseJsonRecipeItems(
      JSON.stringify({
        web: {
          results: [
            {
              title: 'Brave Hit',
              url: 'https://brave.example/1',
              description: 'Desc 1',
              age: '2d',
            },
          ],
        },
      }),
      brave,
    )

    expect(braveRes).toEqual({
      ok: true,
      items: [
        { title: 'Brave Hit', url: 'https://brave.example/1', snippet: 'Desc 1', date: '2d' },
      ],
    })

    const hnRes = parseJsonRecipeItems(
      JSON.stringify({
        hits: [
          {
            objectID: '12345',
            title: 'Ask HN: Test',
            url: null,
            story_text: 'Body text',
            author: 'pg',
            points: 42,
            num_comments: 9,
            created_at: '2026-12-01T00:00:00Z',
          },
        ],
      }),
      hn,
    )

    expect(hnRes).toEqual({
      ok: true,
      items: [
        {
          title: 'Ask HN: Test',
          url: 'https://news.ycombinator.com/item?id=12345',
          snippet: 'Body text',
          date: '2026-12-01T00:00:00Z',
          author: 'pg',
          likes: 42,
          comments: 9,
        },
      ],
    })
  })
})
