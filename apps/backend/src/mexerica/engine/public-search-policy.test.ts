import { expect, test } from 'bun:test'

import { quotedSearch, searchDigest, searchQuery } from './public-search-policy'

const now = Date.parse('2026-12-20T12:00:00Z')
const model = 'claude-haiku-4-5-20251001'

test('validates the exact visible query without silently normalizing it', () => {
  expect(searchQuery('Horário do museu amanhã')).toBe(true)
  expect(searchDigest('Horário do museu amanhã')).not.toBe(searchDigest('Horário do museu hoje'))
  for (const query of [
    '',
    ' public search',
    'public search ',
    'public\nnote',
    'public\u202e',
    'x'.repeat(501),
  ])
    expect(searchQuery(query)).toBe(false)
})

test('reserves the documented model window and output for every server-tool sample', () => {
  expect(quotedSearch(model, 2_240_000, now)).toEqual({
    revision: 'anthropic-direct-2026-12-20',
    anthropicVersion: '2026-10-21',
    expiresAt: Date.UTC(2027, 0, 20),
    maxRequestCostMicros: 2_240_000,
    maxOutputTokensPerSample: 512,
  })
  expect(quotedSearch(model, 2_239_999, now)).toBeUndefined()
  expect(quotedSearch(model, 20_000, now)).toBeUndefined()
  expect(quotedSearch('claude-haiku-4-5', 5_000_000, now)).toBeUndefined()
  expect(quotedSearch('claude-new', 5_000_000, now)).toBeUndefined()
  expect(quotedSearch(model, 5_000_000, Date.UTC(2026, 11, 19))).toBeUndefined()
  expect(quotedSearch(model, 5_000_000, Date.UTC(2027, 0, 20))).toBeUndefined()
  expect(quotedSearch(model, 5_000_000, Number.NaN)).toBeUndefined()
})
