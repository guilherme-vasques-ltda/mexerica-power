import assert from 'node:assert/strict'
import { test } from 'node:test'

import { games } from './examples.ts'
import { gameOffer, isGame, parseProposal, revise } from './project.ts'

import type { AgentPersistedMessage } from '../../api/agent-types'

const base = games[0]
const level = base.levels[0]

test('Only accept complete, bounded projects or exact changes', () => {
  for (const game of games) assert.ok(isGame(game))
  for (const value of [
    null,
    {},
    [],
    { speed: 1.2 },
    { speed: 0 },
    { level: 1, changes: {} },
    { level: 1, changes: { seconds: '30' } },
    { ...base, code: 'unexpected' },
    { ...base, version: 2 },
    { ...base, levels: Array(9).fill(level) },
    { ...base, levels: [{ ...level, ai: 'unknown' }] },
    { ...base, levels: [{ ...level, wrap: 0 }] },
    { ...base, title: 'a'.repeat(61) },
  ])
    assert.equal(parseProposal(JSON.stringify(value)), null)
  assert.equal(parseProposal('{"__proto__":{}}'), null)
  assert.equal(parseProposal(' '.repeat(8193) + '{"speed":1}'), null)
})
test('Stage changes preserve unrelated fields and cannot add missing stages', () => {
  const patch = { level: 1, changes: { seconds: 55 } }

  assert.deepEqual(revise(base, patch), {
    ...base,
    levels: [{ ...level, seconds: 55 }, base.levels[1]],
  })
  assert.equal(level.seconds, 40)
  assert.equal(revise(undefined, patch), null)
  assert.equal(revise(base, { ...patch, level: 3 }), null)
  assert.equal(revise(base, { level: 1, changes: { goal: 'survive' } }), null)
})
test('Only finished proposals from the installed Bot are actionable', () => {
  const message = { metadata: { sender: { id: 'game', type: 'agent' } } } as AgentPersistedMessage
  const text = ['Example', '```mexerica-games', '{"speed":3}', '```'].join('\n')

  assert.deepEqual(gameOffer(message, 'game', text)?.proposal, { speed: 3 })
  assert.equal(gameOffer(message, 'other', text), null)
  assert.equal(gameOffer({ ...message, stoppedByUser: true }, 'game', text), null)
  assert.equal(gameOffer(message, 'game', text.slice(0, -1)), null)
})
