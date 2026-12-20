import assert from 'node:assert/strict'
import { test } from 'node:test'

import { nextBotName } from './connectionState.ts'
import { MUSE_EVERY_MINUTES, museSetupMessage, museStateText } from './museState.ts'

const now = Date.parse('2026-12-20T12:00:00Z')

test('Muse says how often it comes by, and when it last came', () => {
  assert.equal(museStateText({ kind: 'setup' }, now), 'Not connected in Muse yet')
  assert.equal(
    museStateText({ kind: 'waiting' }, now),
    `Waiting for Muse to come by (every ${String(MUSE_EVERY_MINUTES)} min)`,
  )
  assert.match(
    museStateText({ kind: 'seen', at: new Date(now - 120_000).toISOString() }, now),
    /^Muse last came by /u,
  )
  assert.equal(museStateText({ kind: 'unknown' }, now), 'Connected to Muse')
})

test('the message for Muse names the connector, the limits and the schedule, never an address', () => {
  const message = museSetupMessage('Mexerica')

  assert.match(message, /“Mexerica” connector/u)
  assert.match(message, /needs my OK/u)
  assert.match(message, new RegExp(`Every ${String(MUSE_EVERY_MINUTES)} minutes`, 'u'))
  assert.doesNotMatch(message, /https?:/u)
})

test('a Muse connection gets its own plain name', () => {
  assert.equal(nextBotName([], 'Muse'), 'Muse')
  assert.equal(nextBotName(['Grok', 'muse'], 'Muse'), 'Muse 2')
  assert.equal(nextBotName(['Muse']), 'Grok')
})
