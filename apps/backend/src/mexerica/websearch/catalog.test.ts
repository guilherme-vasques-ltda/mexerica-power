import { describe, expect, test } from 'bun:test'

import { loadRecipeCatalog, selectRecipes } from './catalog'

describe('websearch catalog', () => {
  test('loads and validates the bundled clean-room recipes.yaml', () => {
    const catalog = loadRecipeCatalog()

    expect(catalog.version).toBe(1)
    expect(catalog.recipes.some((r) => r.name === 'exa-public')).toBe(true)
    expect(catalog.recipes.some((r) => r.name === 'duckduckgo')).toBe(true)
    expect(catalog.recipes.some((r) => r.name === 'brave')).toBe(true)
    expect(catalog.recipes.some((r) => r.name === 'tavily')).toBe(true)
    expect(catalog.recipes.some((r) => r.name === 'direct-html')).toBe(true)
    expect(catalog.recipes.some((r) => r.name === 'hn-algolia')).toBe(true)
  })

  test('rejects malformed YAML, negative pricing, paid-on-free, and prototype dot-paths', () => {
    expect(() => loadRecipeCatalog({ yamlText: 'version: 1\nrecipes: [' })).toThrow()

    expect(() =>
      loadRecipeCatalog({
        yamlText: `
version: 1
recipes:
  - name: bad-free
    kind: search
    tier: free
    priority: 1
    enabledByDefault: true
    pricing: { perCallUsd: 0.01, perItemUsd: 0 }
    transport: http
    method: GET
    url: https://example.com
    parser: duckduckgo-html
`,
      }),
    ).toThrow()

    expect(() =>
      loadRecipeCatalog({
        yamlText: `
version: 1
recipes:
  - name: bad-path
    kind: search
    tier: paid
    priority: 1
    enabledByDefault: true
    pricing: { perCallUsd: 0.01, perItemUsd: 0 }
    transport: http
    method: GET
    url: https://example.com
    parser: json
    resultsPath: results.__proto__.items
    itemMap: { title: title, url: url, snippet: snippet }
`,
      }),
    ).toThrow()
  })

  test('orders free recipes ahead of paid recipes', () => {
    const catalog = loadRecipeCatalog()

    // No free search runs unless whoever runs the server names it.
    expect(selectRecipes(catalog, { kind: 'search', paidFallback: false })).toEqual([])

    const freeOnly = selectRecipes(catalog, {
      kind: 'search',
      paidFallback: false,
      enabledRecipes: ['exa-public', 'duckduckgo'],
    })

    expect(freeOnly.map((r) => r.name)).toEqual(['exa-public', 'duckduckgo'])

    const withPaid = selectRecipes(catalog, {
      kind: 'search',
      paidFallback: true,
      enabledRecipes: ['brave', 'exa-public', 'duckduckgo'],
    })

    expect(withPaid.map((r) => r.name)).toEqual(['exa-public', 'duckduckgo', 'brave'])

    const socialReddit = selectRecipes(catalog, {
      kind: 'social',
      platform: 'reddit',
      paidFallback: true,
      enabledRecipes: ['tavily-social', 'exa-reddit'],
    })

    expect(socialReddit.map((r) => r.name)).toEqual(['exa-reddit', 'tavily-social'])
  })
})
