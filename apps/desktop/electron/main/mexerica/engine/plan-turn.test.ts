import assert from 'node:assert/strict'
import test from 'node:test'

import { planLedger } from './plan-turn.ts'

const scope = { sessionId: 'session', turnKey: 'turn', proposalId: 'proposal' }

test('records attempts in order, attaches evidence to the proposal and closes once', () => {
  const log = planLedger(scope)

  log.boundary('channel_read', true)
  log.boundary('channel_read', false)
  log.boundary('plugin_propose', true)
  assert.deepEqual(log.close(false), {
    ...scope,
    v: 1,
    events: [
      { seq: 1, name: 'channel_read' },
      { seq: 2, name: 'plugin_propose' },
    ],
    end: { lastSeq: 2, proposalId: 'proposal' },
  })
  assert.equal(log.closed(), true)
  assert.throws(() => log.boundary('channel_post', true))
  assert.throws(() => log.close(false))
})

test('an uncertain prefix and an unfinished batch cannot seal', () => {
  for (const [earlier, hasFollowers] of [
    ['missing_end', false],
    ['unknown', false],
    ['unrecorded', false],
    [undefined, true],
  ] as const) {
    const log = planLedger(scope)

    if (earlier) log.boundary(earlier === 'missing_end' ? 'channel_read' : earlier, true)
    if (earlier === 'unknown') log.boundary(earlier, false)
    if (earlier !== 'unrecorded') log.boundary('plugin_propose', true)
    assert.equal(log.close(hasFollowers), undefined)
    assert.equal(log.closed(), true)
  }
})
