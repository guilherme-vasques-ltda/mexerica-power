import { expect, test } from 'bun:test'

import { rankFirstModels } from './rank'

import type { CatalogModel } from '../model-catalog/catalog'

const NOW = new Date('2027-01-02')

const model = (id: string, released: string, output: number, more: Partial<CatalogModel> = {}) =>
  ({
    id,
    provider: id.split('/')[0]!,
    name: id,
    price: { input: output / 5, output },
    releasedAt: new Date(released),
    firstSeenAt: NOW,
    lastSeenAt: NOW,
    baseline: true,
    missing: 0,
    ...more,
  }) satisfies CatalogModel

const CATALOG = [
  model('google/gemini-3-8-flash', '2026-09-02', 7.5),
  model('google/gemini-3-6-flash', '2026-07-21', 7.5),
  model('google/gemini-3-5-flash-lite', '2026-07-21', 2.5),
  model('google/gemini-2-5-flash-lite', '2025-06-17', 0.4, { deprecated: true }),
  model('google/gemini-3-1-flash-image', '2026-05-28', 3),
  model('anthropic/claude-opus-5-6', '2026-12-21', 20),
  model('anthropic/claude-fable-5-2', '2026-11-09', 40),
  model('anthropic/claude-sonnet-5-6', '2026-12-21', 10),
  model('anthropic/claude-sonnet-4-6', '2026-02-17', 9),
]

const rank = (...ids: string[]) =>
  rankFirstModels(
    ids.map((id) => ({ id, name: id })),
    CATALOG,
    NOW,
  ).map(({ id }) => id)

test('current everyday models come first, then older, then expensive ones', () => {
  expect(
    rank(
      'anthropic/claude-fable-5-2',
      'anthropic/claude-opus-5-6',
      'anthropic/claude-sonnet-4-6',
      'anthropic/claude-sonnet-5-6',
    ),
  ).toEqual([
    'anthropic/claude-sonnet-5-6',
    'anthropic/claude-sonnet-4-6',
    'anthropic/claude-opus-5-6',
    'anthropic/claude-fable-5-2',
  ])
})

test('free, retired and specialized models are left out', () => {
  expect(
    rank(
      'opencode/big-pickle',
      'google/gemini-2.5-flash-lite',
      'google/gemini-3.1-flash-image',
      'google/gemini-3.5-flash-lite',
      'google/gemini-3.6-flash',
      'google/gemini-3.8-flash',
    ),
  ).toEqual(['google/gemini-3.5-flash-lite', 'google/gemini-3.8-flash', 'google/gemini-3.6-flash'])
  expect(rank('opencode/big-pickle')).toEqual([])
})

test('the light Google model comes first only on a key of Google itself, after other makers', () => {
  expect(
    rank('google/gemini-3.8-flash', 'google/gemini-3.5-flash-lite', 'anthropic/claude-sonnet-5.6'),
  ).toEqual([
    'anthropic/claude-sonnet-5.6',
    'google/gemini-3.5-flash-lite',
    'google/gemini-3.8-flash',
  ])
  expect(
    rank('openrouter/google/gemini-3.5-flash-lite', 'openrouter/google/gemini-3.8-flash')[0],
  ).toBe('openrouter/google/gemini-3.8-flash')
})

test('a model is known through any provider that resells it', () => {
  expect(
    rank('openrouter/anthropic/claude-opus-5.6', 'openrouter/anthropic/claude-sonnet-5.6'),
  ).toEqual(['openrouter/anthropic/claude-sonnet-5.6', 'openrouter/anthropic/claude-opus-5.6'])
})

test('models the catalog does not know follow, as listed', () => {
  expect(rank('local/b', 'local/whisper', 'local/a', 'google/gemini-3.8-flash')).toEqual([
    'google/gemini-3.8-flash',
    'local/b',
    'local/a',
  ])
})
