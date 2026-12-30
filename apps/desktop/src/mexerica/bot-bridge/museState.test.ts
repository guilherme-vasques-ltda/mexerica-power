import assert from 'node:assert/strict'
import { test } from 'node:test'

import { nextBotName } from './connectionState.ts'
import {
  MUSE_EVERY_MINUTES,
  museManualMessage,
  museScheduleMessage,
  museStateText,
} from './museState.ts'

const now = Date.parse('2026-12-20T12:00:00Z')

test('Muse distinguishes a pending check-in from contact', () => {
  assert.equal(museStateText({ kind: 'setup' }, now), 'Not connected in Muse yet')
  assert.equal(museStateText({ kind: 'waiting' }, now), 'Waiting for Muse to check in')
  assert.match(
    museStateText({ kind: 'seen', at: new Date(now - 120_000).toISOString() }, now),
    /^Last contact from Muse: /u,
  )
  assert.equal(museStateText({ kind: 'unknown' }, now), 'Connected to Muse')
})

test('the manual request is once and the recurring request depends on Muse', () => {
  const manual = museManualMessage('Mexerica')
  const schedule = museScheduleMessage('Mexerica')

  assert.match(manual, /“Mexerica” connector/u)
  assert.match(manual, /needs my OK/u)
  assert.match(manual, /check in once/u)
  assert.doesNotMatch(manual, /recurring check-ins/u)
  assert.match(schedule, /If Muse supports recurring check-ins/u)
  assert.match(schedule, new RegExp(`every ${String(MUSE_EVERY_MINUTES)} minutes`, 'u'))
  assert.match(schedule, /Tell me if scheduling is unavailable/u)
  assert.doesNotMatch(`${manual}${schedule}`, /https?:/u)
})

test('a Muse connection gets its own plain name', () => {
  assert.equal(nextBotName([], 'Muse'), 'Muse')
  assert.equal(nextBotName(['Grok', 'muse'], 'Muse'), 'Muse 2')
  assert.equal(nextBotName(['Muse']), 'Grok')
})
