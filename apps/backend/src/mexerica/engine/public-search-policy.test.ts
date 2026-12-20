import { expect, test } from 'bun:test'

import { consentedSearch, quotedSearch } from './public-search-policy'

const now = Date.parse('2026-12-01T12:00:00Z')
const normal = { type: 'text', text: '/web 0.03 public opening hours' }
const quote = {
  model: 'claude-test',
  revision: 'fixture',
  expiresAt: '2026-12-01T12:01:00Z',
  searchCostMicros: 10_000,
  maxBilledInputTokens: 1000,
  inputMicrosPerMillion: 10_000_000,
  outputMicrosPerMillion: 19_531_250,
}

test('only an exact standalone query with a USD limit constitutes consent', () => {
  expect(consentedSearch([normal])).toEqual({
    query: 'public opening hours',
    maxCostMicros: 30_000,
  })
  for (const parts of [
    [],
    [normal, { type: 'file' }],
    [{ type: 'text', text: `> ${normal.text}` }],
    [{ type: 'text', text: '/web public opening hours' }],
    [{ type: 'text', text: '/web 0 private backup' }],
    [{ type: 'text', text: `/web 0.05 public\nprivate note` }],
  ])
    expect(consentedSearch(parts)).toBeUndefined()
})

test('only a unique and current quote within the limit can be reserved', () => {
  expect(quotedSearch(JSON.stringify([quote]), quote.model, 30_000, now)).toEqual({
    ...quote,
    maxRequestCostMicros: 30_000,
  })
  expect(quotedSearch(JSON.stringify([quote]), quote.model, 29_999, now)).toBeUndefined()
  expect(quotedSearch(JSON.stringify([quote, quote]), quote.model, 30_000, now)).toBeUndefined()
  expect(quotedSearch(JSON.stringify([quote]), 'other', 30_000, now)).toBeUndefined()
  expect(quotedSearch(JSON.stringify([quote]), quote.model, 30_000, now + 60_000)).toBeUndefined()
  expect(quotedSearch(undefined, quote.model, 30_000, now)).toBeUndefined()
})
