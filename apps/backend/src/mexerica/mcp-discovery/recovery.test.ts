import { expect, test } from 'bun:test'

import { McpListError } from '@/lib/mcp/list-errors'

import { createDiscoveryRecovery, temporaryDeclarationFailure } from './recovery'

const FIRST = { teamId: 'team', userId: 'person', sessionId: 'first' }
const SECOND = { ...FIRST, sessionId: 'second' }
const HEALTHY = { ...FIRST, sessionId: 'third' }
const SELECTED = new Map([
  ['calendar', 'one'],
  ['tasks', 'one'],
])
const DOWN = new Map([['calendar', 'temporary']] as const)
const BACK = new Map([
  ['calendar', 'offered'],
  ['tasks', 'offered'],
] as const)

test('notices occur once in each affected conversation and never in a neighboring scope', () => {
  const store = createDiscoveryRecovery()

  for (const scope of [FIRST, SECOND])
    expect(store.finish(store.begin(scope), SELECTED, DOWN)).toEqual([])
  for (const scope of [HEALTHY, { ...FIRST, teamId: 'other' }, { ...FIRST, userId: 'other' }])
    expect(store.finish(store.begin(scope), SELECTED, BACK)).toEqual([])
  for (const scope of [FIRST, SECOND]) {
    const attempt = store.begin(scope)

    expect(store.needsConfirmation(attempt, BACK)).toBe(true)
    expect(store.finish(attempt, SELECTED, BACK)).toEqual(['calendar'])
    expect(store.finish(store.begin(scope), SELECTED, BACK)).toEqual([])
  }
  store.finish(store.begin(FIRST), SELECTED, DOWN)
  expect(store.finish(store.begin(FIRST), SELECTED, BACK)).toEqual(['calendar'])
})

test('an empty or excluded list cannot confirm recovery; revocation, edits, and expiry erase the omission', () => {
  let now = 0
  const store = createDiscoveryRecovery(() => now)

  store.finish(store.begin(FIRST), SELECTED, DOWN)
  expect(
    store.finish(store.begin(FIRST), SELECTED, new Map([['calendar', 'unconfirmed']])),
  ).toEqual([])
  expect(store.finish(store.begin(FIRST), SELECTED, BACK)).toEqual(['calendar'])
  store.finish(store.begin(FIRST), SELECTED, DOWN)
  expect(store.finish(store.begin(FIRST), new Map(), BACK)).toEqual([])
  expect(store.finish(store.begin(FIRST), SELECTED, BACK)).toEqual([])
  store.finish(store.begin(FIRST), SELECTED, DOWN)
  expect(store.finish(store.begin(FIRST), new Map([['calendar', 'two']]), BACK)).toEqual([])
  store.finish(store.begin(FIRST), SELECTED, DOWN)
  now += 60_001
  expect(store.finish(store.begin(FIRST), SELECTED, BACK)).toEqual([])
})

test('older concurrent assembly cannot re-arm or consume a newer receipt', () => {
  const store = createDiscoveryRecovery()

  store.finish(store.begin(FIRST), SELECTED, DOWN)
  const first = store.begin(FIRST)
  const second = store.begin(FIRST)

  expect(store.finish(first, SELECTED, BACK)).toEqual([])
  expect(store.finish(second, SELECTED, BACK)).toEqual(['calendar'])
  expect(store.finish(first, SELECTED, DOWN)).toEqual([])
  expect(store.finish(store.begin(FIRST), SELECTED, BACK)).toEqual([])
})

test('only temporary declaration failures qualify, including known HTTP and transport statuses', () => {
  expect(
    temporaryDeclarationFailure(new McpListError('unavailable', 'invalid_protocol', 503)),
  ).toBe(true)
  expect(temporaryDeclarationFailure({ cause: { code: 'ECONNRESET' } })).toBe(true)
  expect(temporaryDeclarationFailure({ name: 'TimeoutError' })).toBe(true)
  expect(temporaryDeclarationFailure(new McpListError('sign in', 'invalid_protocol', 401))).toBe(
    false,
  )
  expect(temporaryDeclarationFailure(new McpListError('too large', 'response_too_large'))).toBe(
    false,
  )
  expect(temporaryDeclarationFailure(new McpListError('bad response'))).toBe(false)
  expect(temporaryDeclarationFailure(new Error('anything'))).toBe(false)
})
