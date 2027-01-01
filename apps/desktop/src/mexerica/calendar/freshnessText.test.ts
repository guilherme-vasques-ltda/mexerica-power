import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ago, freshnessText } from './freshnessText.ts'

const now = new Date('2026-12-31T12:00:00.000Z')
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString()

test('each state has its own words, with the time only when the server sent it', () => {
  const readAt = minutesAgo(2)

  assert.equal(freshnessText({ state: 'complete', readAt }, now).text, 'Updated 2 min. ago')
  assert.equal(freshnessText({ state: 'complete' }, now).text, 'Updated')
  assert.equal(freshnessText({ state: 'partial', readAt }, now).text, 'Incomplete')
  assert.equal(
    freshnessText({ state: 'stale', readAt: minutesAgo(20) }, now).text,
    'Not updated · last read 20 min. ago',
  )
  assert.equal(freshnessText({ state: 'stale' }, now).text, 'Not updated')
  assert.equal(freshnessText({ state: 'unread' }, now).text, 'Could not read')
  assert.equal(freshnessText({ state: 'reconnect' }, now).text, 'Connect again')
  assert.equal(freshnessText({ state: 'reading' }, now).text, 'Reading…')
})

test('the absolute time is in the title, and there is none without readAt', () => {
  assert.match(freshnessText({ state: 'complete', readAt: minutesAgo(2) }, now).title!, /2026/u)
  assert.equal(freshnessText({ state: 'complete' }, now).title, undefined)
})

test('a server clock ahead of this one never reads as time to come', () => {
  assert.equal(ago(minutesAgo(-90), now), 'now')
  assert.equal(ago(minutesAgo(0), now), 'now')
  assert.equal(ago(minutesAgo(180), now), '3 hr. ago')
})

test('past a day, days are counted on the calendar of the person’s time zone', () => {
  const zone = process.env.TZ

  process.env.TZ = 'America/Sao_Paulo'
  // 30 hours back is already two days before, from the small hours of a day.
  const early = new Date('2026-12-31T04:00:00.000Z')

  assert.equal(ago('2026-12-29T22:00:00.000Z', early), '2 days ago')
  assert.equal(ago('2026-12-30T03:30:00.000Z', early), 'yesterday')
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})
