import assert from 'node:assert/strict'
import test from 'node:test'

import {
  activeSilence,
  mayNotifyNow,
  MAX_SILENCE_MS,
  NOTICE_KINDS,
  SILENCED_BY_HAND,
  silenceEnd,
} from './notice-rule.ts'

const SAO_PAULO = 'America/Sao_Paulo'
const NEW_YORK = 'America/New_York'
const at = (iso: string) => new Date(iso)
const later = (from: Date, ms: number) => new Date(from.getTime() + ms)
const now = at('2026-12-22T18:30:00Z')

test('one and two hours end on time, and by hand has no date', () => {
  assert.equal(silenceEnd('one_hour', now, SAO_PAULO), '2026-12-22T19:30:00.000Z')
  assert.equal(silenceEnd('two_hours', now, SAO_PAULO), '2026-12-22T20:30:00.000Z')
  assert.equal(silenceEnd('manual', now, SAO_PAULO), SILENCED_BY_HAND)
})

test('until 8:00 is today before 8:00, tomorrow from 8:00 on, and crosses midnight', () => {
  const morning = (iso: string) => silenceEnd('morning', at(iso), SAO_PAULO)

  assert.equal(morning('2026-12-22T09:15:40Z'), '2026-12-22T11:00:00.000Z')
  assert.equal(morning('2026-12-22T11:00:20Z'), '2026-12-23T11:00:00.000Z')
  assert.equal(morning('2026-12-23T01:30:00Z'), '2026-12-23T11:00:00.000Z')
  assert.equal(morning('2026-12-23T03:00:00Z'), '2026-12-23T11:00:00.000Z')
})

test('until 8:00 stays 8:00 across a clock change, never past the limit', () => {
  const morning = (iso: string) => silenceEnd('morning', at(iso), NEW_YORK)

  // Clocks go forward on March 14, 2027 and back on November 7, 2027.
  assert.equal(morning('2027-03-14T03:00:00Z'), '2027-03-14T12:00:00.000Z')
  assert.equal(morning('2027-11-07T02:00:00Z'), '2027-11-07T13:00:00.000Z')
  const longest = at('2027-11-06T12:00:00Z')
  const end = silenceEnd('morning', longest, NEW_YORK)

  assert.equal(at(end).getTime() - longest.getTime(), MAX_SILENCE_MS)
  assert.equal(activeSilence(end, longest), end)
})

test('a silence holds until its end and not a moment more', () => {
  const end = silenceEnd('one_hour', now, SAO_PAULO)

  assert.equal(activeSilence(end, later(now, 3_599_999)), end)
  assert.equal(activeSilence(end, at(end)), null)
  assert.equal(activeSilence(SILENCED_BY_HAND, later(now, 90 * MAX_SILENCE_MS)), SILENCED_BY_HAND)
})

test('a value that cannot be right counts as off', () => {
  for (const value of [
    null,
    undefined,
    '',
    'soon',
    42,
    {},
    later(now, MAX_SILENCE_MS + 1).toISOString(),
  ])
    assert.equal(activeSilence(value, now), null)
  // The clock went back two days: the saved end is now too far away to believe.
  const end = silenceEnd('one_hour', now, SAO_PAULO)

  assert.equal(activeSilence(end, later(now, -2 * 24 * 3_600_000)), null)
})

test('a silence holds every kind except a Bot waiting and account security', () => {
  const silencedUntil = silenceEnd('one_hour', now, SAO_PAULO)
  const ringing = NOTICE_KINDS.filter((kind) => mayNotifyNow({ kind, silencedUntil, now }))

  assert.deepEqual(ringing, ['needs_you', 'security'])
  for (const kind of NOTICE_KINDS) assert.ok(mayNotifyNow({ kind, silencedUntil: null, now }))
})
