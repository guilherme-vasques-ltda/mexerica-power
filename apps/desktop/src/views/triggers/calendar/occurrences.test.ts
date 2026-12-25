import assert from 'node:assert/strict'
import { test } from 'node:test'

import { buildScheduleEvents, cronOccurrencesInRange, nextOccurrencesAfter } from './occurrences.ts'

import type { AgentTrigger } from '../../../api.ts'

const trigger = (overrides: Partial<AgentTrigger>): AgentTrigger =>
  ({
    id: 't1',
    userId: 'u1',
    name: 'Daily report',
    triggerType: 'cron',
    cronExpression: '0 9 * * *',
    messageTemplate: 'report',
    enabled: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  }) as AgentTrigger

test('expands a daily cron across a week, boundaries included at start only', () => {
  const start = new Date('2026-08-16T00:00:00Z')
  const end = new Date('2026-08-23T00:00:00Z')
  const runs = cronOccurrencesInRange('0 0 * * *', start, end)

  // Midnight fires: the 16th (exactly at range start) through the 22nd — the
  // 23rd is the exclusive end and stays out.
  assert.equal(runs.length, 7)
  assert.equal(runs[0].getTime(), start.getTime())
  assert.equal(runs[6].getUTCDate(), 22)
})

test('invalid expressions expand to nothing', () => {
  assert.deepEqual(cronOccurrencesInRange('not a cron', new Date(), new Date()), [])
})

test('buildScheduleEvents keeps cron triggers, flagging disabled ones', () => {
  const start = new Date('2026-08-17T00:00:00Z')
  const end = new Date('2026-08-18T00:00:00Z')
  const events = buildScheduleEvents(
    [
      trigger({ id: 'on' }),
      trigger({ id: 'off', enabled: false, cronExpression: '0 10 * * *' }),
      trigger({ id: 'hook', triggerType: 'webhook', cronExpression: undefined }),
    ],
    start,
    end,
  )

  assert.deepEqual(
    events.map((event) => ({ triggerId: event.triggerId, enabled: event.enabled })),
    [
      { triggerId: 'on', enabled: true },
      { triggerId: 'off', enabled: false },
    ],
  )
  assert.equal(events[0].start.getUTCHours(), 9)
})

test('cron expressions are expanded in UTC whatever the viewer zone', () => {
  const runs = cronOccurrencesInRange(
    '0 9 * * 1',
    new Date('2026-09-20T00:00:00Z'),
    new Date('2026-09-27T00:00:00Z'),
  )

  assert.deepEqual(
    runs.map((run) => run.toISOString()),
    ['2026-09-21T09:00:00.000Z'],
  )
  assert.equal(
    nextOccurrencesAfter('30 23 * * *', new Date('2026-09-21T00:00:00Z'), 1)[0].toISOString(),
    '2026-09-21T23:30:00.000Z',
  )
})

test('nextOccurrencesAfter returns the runs strictly after the given time', () => {
  const after = new Date('2026-08-20T09:00:00Z')
  const next = nextOccurrencesAfter('0 9 * * *', after, 2)

  assert.equal(next.length, 2)
  assert.equal(next[0].getUTCDate(), 21)
  assert.equal(next[1].getUTCDate(), 22)
})

test('imported schedules use their IANA clock across daylight saving time', () => {
  const winter = nextOccurrencesAfter(
    '0 9 * * *',
    new Date('2026-01-01T00:00:00Z'),
    1,
    'Europe/Warsaw',
  )
  const summer = nextOccurrencesAfter(
    '0 9 * * *',
    new Date('2026-07-01T00:00:00Z'),
    1,
    'Europe/Warsaw',
  )

  assert.equal(winter[0].toISOString(), '2026-01-01T08:00:00.000Z')
  assert.equal(summer[0].toISOString(), '2026-07-01T07:00:00.000Z')
  const events = buildScheduleEvents(
    [trigger({ timeZone: 'Europe/Warsaw' })],
    new Date('2026-07-01T00:00:00Z'),
    new Date('2026-07-02T00:00:00Z'),
  )

  assert.equal(events[0].start.toISOString(), '2026-07-01T07:00:00.000Z')
})
