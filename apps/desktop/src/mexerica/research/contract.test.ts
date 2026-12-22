import assert from 'node:assert/strict'
import test from 'node:test'

import { hasWorkingKey, parseResearchOffer, parseResearchState } from './contract.ts'

const key = { provider: 'exa', last4: 'a1b2', status: 'ok', checkedAt: '2026-12-21T00:00:00Z' }

test('an older server, or one with research off, offers nothing', () => {
  for (const answer of [null, {}, { research: {} }, { research: { services: [] } }])
    assert.equal(parseResearchOffer(answer), null)
})

test('a service this app does not know is left out of the offer', () => {
  assert.deepEqual(
    parseResearchOffer({
      research: { services: ['exa', 'newer'], callsPerTurn: 10, callsPerDay: 50 },
    }),
    { services: ['exa'], callsPerTurn: 10, callsPerDay: 50 },
  )
})

test('the state holds one service in use, the last four of each key and the Bots of each', () => {
  const state = parseResearchState({
    active: 'exa',
    keys: [key, { ...key, provider: 'firecrawl', status: 'invalid' }],
    bots: { exa: ['b1'], firecrawl: [] },
  })

  assert.equal(state.active, 'exa')
  assert.deepEqual(state.bots, { exa: ['b1'], firecrawl: [] })
  assert.equal(hasWorkingKey(state, 'exa'), true)
  assert.equal(hasWorkingKey(state, 'firecrawl'), false)
})

test('an answer that cannot be read fails, never reads as nothing in use', () => {
  const good = { active: null, keys: [], bots: { exa: [], firecrawl: [] } }

  assert.equal(parseResearchState(good).active, null)
  for (const broken of [
    null,
    { ...good, active: ['exa', 'firecrawl'] },
    { ...good, active: undefined },
    { ...good, keys: null },
    { ...good, bots: { exa: 1, firecrawl: [] } },
  ])
    assert.throws(() => parseResearchState(broken))
})
