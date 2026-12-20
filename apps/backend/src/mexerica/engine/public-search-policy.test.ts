import { expect, test } from 'bun:test'

import { consentedSearch, quotedSearch } from './public-search-policy'

const now = Date.parse('2026-12-20T12:00:00Z')
const normal = { type: 'text', text: '/web 0.03 public opening hours' }
const model = 'claude-haiku-4-5-20251001'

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

test('reserves the documented model window and output for every server-tool sample', () => {
  expect(quotedSearch(model, 2_238_160, now)).toEqual({
    revision: 'anthropic-direct-2026-12-20',
    anthropicVersion: '2026-10-21',
    expiresAt: Date.UTC(2027, 0, 20),
    maxRequestCostMicros: 2_238_160,
    maxOutputTokensPerSample: 512,
  })
  expect(quotedSearch(model, 2_238_159, now)).toBeUndefined()
  expect(quotedSearch(model, 20_000, now)).toBeUndefined()
  expect(quotedSearch('claude-haiku-4-5', 5_000_000, now)).toBeUndefined()
  expect(quotedSearch('claude-new', 5_000_000, now)).toBeUndefined()
  expect(quotedSearch(model, 5_000_000, Date.UTC(2026, 11, 19))).toBeUndefined()
  expect(quotedSearch(model, 5_000_000, Date.UTC(2027, 0, 20))).toBeUndefined()
  expect(quotedSearch(model, 5_000_000, Number.NaN)).toBeUndefined()
})
