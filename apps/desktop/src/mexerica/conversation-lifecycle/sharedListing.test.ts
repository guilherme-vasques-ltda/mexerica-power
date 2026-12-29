import assert from 'node:assert/strict'
import { test } from 'node:test'

import { sharedListing, withLifecycle } from './sharedListing.ts'

import type { AgentConversation } from '../../api/agent-types.ts'
import type { ConversationLifecycle } from './contract.ts'

const ACTIVE: ConversationLifecycle = { settledAt: null, snoozedUntil: null, wokeReason: null }
const DONE = { ...ACTIVE, settledAt: '2026-12-20T09:00:00.000Z' }
const SNOOZED = { ...ACTIVE, snoozedUntil: '2026-12-26T09:00:00.000Z' }
const MERGED = {
  ...DONE,
  automaticCompletion: { completedAt: '2026-12-20T09:00:00.000Z', never: false },
}
const row = (sessionId: string, listed?: ConversationLifecycle, own = listed) =>
  ({
    sessionId,
    ...(own && { lifecycle: own }),
    ...(listed && { listedLifecycle: listed }),
  }) as AgentConversation
const many = (count: number) =>
  Array.from({ length: count }, (_, index) => row(`t${String(index)}`, ACTIVE))
const ids = (rows: AgentConversation[] | undefined) => rows?.map(({ sessionId }) => sessionId)

test('each filter keeps the rows the server puts there, in the same order', () => {
  const rows = [row('a', ACTIVE), row('d', DONE), row('s', SNOOZED), row('m', MERGED, ACTIVE)]

  assert.deepEqual(ids(sharedListing(rows, 'active')?.rows), ['a'])
  assert.deepEqual(ids(sharedListing(rows, 'settled')?.rows), ['d', 'm'])
  assert.deepEqual(ids(sharedListing(rows, 'snoozed')?.rows), ['s'])
  assert.equal(sharedListing(rows, 'active')?.complete, true)
})

test('a row shows its automatic completion, and any other row is the very same object', () => {
  const rows = [row('d', DONE), row('m', MERGED, ACTIVE)]
  const shared = sharedListing(rows, 'settled')

  assert.equal(shared?.rows[0], rows[0])
  assert.deepEqual(shared?.rows[1]?.lifecycle, MERGED)
  assert.deepEqual(rows[1]?.lifecycle, ACTIVE)
})

test('a server that does not say where a row goes shares nothing', () => {
  assert.equal(
    sharedListing([row('a', ACTIVE), row('old', undefined, ACTIVE)], 'active'),
    undefined,
  )
  // An empty list has nothing to say, and no filter finds more in it.
  assert.deepEqual(sharedListing([], 'active'), { rows: [], complete: true })
  assert.equal(sharedListing(undefined, 'active'), undefined)
})

// A poll reads each listing's first page. Past it, a row that is done takes the place of an active
// one the filtered listing would have read.
test('more rows than a page are complete only while the filter leaves none out', () => {
  assert.equal(sharedListing([...many(99), row('d', DONE)], 'active')?.complete, true)
  assert.equal(sharedListing([...many(100), row('d', DONE)], 'active')?.complete, false)
  assert.equal(sharedListing(many(900), 'active')?.complete, true)
})

test('a state just changed on this device moves the row at once, before any listing', () => {
  const rows = [withLifecycle(row('a', ACTIVE), DONE), row('b', ACTIVE)]

  assert.deepEqual(ids(sharedListing(rows, 'active')?.rows), ['b'])
  assert.deepEqual(ids(sharedListing(rows, 'settled')?.rows), ['a'])
  assert.equal('listedLifecycle' in withLifecycle(row('old', undefined, ACTIVE), DONE), false)
})
