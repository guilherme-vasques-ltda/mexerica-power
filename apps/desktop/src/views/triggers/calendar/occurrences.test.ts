import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { CronExpression } from 'cron-parser'

import { parseV4CronExpression } from './cron-v4.ts'
import {
  buildScheduleEvents,
  buildWebhookRunEvents,
  cronOccurrencesInRange,
  layoutDayEvents,
  nextOccurrencesAfter,
} from './occurrences.ts'

import type { AgentConversation, AgentTrigger } from '../../../api.ts'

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

test('buildWebhookRunEvents places received webhook runs, always solid', () => {
  const conversations = [
    {
      sessionId: 's1',
      createdAt: '2026-08-19T02:30:00Z',
      triggerRun: { id: 'hook', kind: 'webhook' },
    },
    // A cron trigger's run — not a webhook event, stays off the overlay.
    { sessionId: 's2', createdAt: '2026-08-19T03:00:00Z', triggerRun: { id: 'cron' } },
    { sessionId: 's3', createdAt: 'not a date', triggerRun: { id: 'hook' } },
  ] as AgentConversation[]
  const events = buildWebhookRunEvents(
    [
      trigger({ id: 'hook', triggerType: 'webhook', cronExpression: undefined, enabled: false }),
      trigger({ id: 'cron' }),
    ],
    conversations,
  )

  assert.deepEqual(
    events.map((event) => ({ key: event.key, kind: event.kind, enabled: event.enabled })),
    [{ key: 'run:s1', kind: 'webhook', enabled: true }],
  )
})

const at = (hour: number, minute: number, id: string) => ({
  key: `${id}@${String(hour)}:${String(minute)}`,
  triggerId: id,
  name: id,
  start: new Date(2026, 7, 20, hour, minute),
  enabled: true,
  kind: 'cron' as const,
})

test('lane layout splits overlapping chips and leaves separate ones full-width', () => {
  const positioned = layoutDayEvents([at(9, 0, 'a'), at(9, 15, 'b'), at(14, 0, 'c')])

  assert.deepEqual(
    positioned.map((p) => ({ lane: p.lane, laneCount: p.laneCount })),
    [
      { lane: 0, laneCount: 2 },
      { lane: 1, laneCount: 2 },
      { lane: 0, laneCount: 1 },
    ],
  )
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

/** The fires cron-parser steps to one by one, as the calendar once found all of them. */
function steppedOccurrences(expression: string, start: Date, end: Date, timeZone: string): Date[] {
  const interval = parseV4CronExpression(expression, {
    currentDate: new Date(start.getTime() - 1),
    endDate: end,
    tz: timeZone,
  })
  const found: Date[] = []

  try {
    for (let next = interval.next().toDate(); next < end; next = interval.next().toDate())
      found.push(next)
  } catch {
    // Past the end of the range.
  }

  return found
}

test('finds the fires that stepping through the schedule finds, clock changes included', () => {
  const expressions = [
    '0 * * * *',
    '*/20 0-3,22,23 * * *',
    '30 0,2 * * *',
    '15 9 13 * 5',
    // In Nuuk the 24th loses its 23:00, and the 25th starts right after 22:59.
    '5 20-23 25 * *',
    '0 7 1-30 * 2',
    '0 12 29 feb *',
    '0 8 L * *',
    '0 8 * * 5L',
    '0 8 * * mon#2',
    '0 8 * * 1,L',
    '@daily',
  ]
  // In all ranges but the last the zone's clock changes, near midnight from Santiago on.
  const ranges = [
    ['America/New_York', '2026-10-20T13:17:21.500Z'],
    ['Europe/Lisbon', '2026-03-15T00:00:00Z'],
    ['America/Santiago', '2026-03-20T03:00:00Z'],
    ['Africa/Cairo', '2028-04-10T22:00:00Z'],
    ['America/Nuuk', '2029-03-10T02:00:00Z'],
    ['Atlantic/Azores', '2026-10-15T00:00:00Z'],
    ['Asia/Kathmandu', '2028-02-10T18:15:00Z'],
  ]

  for (const [timeZone, from] of ranges)
    for (const expression of expressions) {
      const start = new Date(from)
      const end = new Date(start.getTime() + 35 * 86_400_000)

      assert.deepEqual(
        cronOccurrencesInRange(expression, start, end, timeZone),
        steppedOccurrences(expression, start, end, timeZone),
        `${expression} in ${timeZone}`,
      )
    }
})

const hourly = (start: string, end: string) =>
  cronOccurrencesInRange('0 * * * *', new Date(start), new Date(end), 'America/New_York').length

test('steps through a schedule only on the days the clock changes', () => {
  const steps = mock.method(CronExpression.prototype, 'next')

  try {
    assert.equal(hourly('2026-07-01T04:00:00Z', '2026-08-01T04:00:00Z'), 31 * 24)
    assert.equal(steps.mock.callCount(), 0)
    // November 1 has 25 hours: its fires, then one step past the end of that day.
    assert.equal(hourly('2026-11-01T04:00:00Z', '2026-12-01T05:00:00Z'), 30 * 24 + 1)
    assert.equal(steps.mock.callCount(), 26)
  } finally {
    steps.mock.restore()
  }
})

// Fires of cron-parser 4.9.0, which runs the schedules, around clock changes that stepping through
// a whole range with cron-parser 5 gets wrong.
const corrected = [
  {
    // The clock goes back 30 minutes on April 5, and cron-parser 5 never gets past that.
    change: 'a half-hour change',
    timeZone: 'Australia/Lord_Howe',
    expression: '0 9 * * *',
    range: ['2026-04-04T13:00:00Z', '2026-04-08T00:00:00Z'],
    // 4.9.0 also fires on the day of the change, which is still left out.
    fires: ['2026-04-05T22:30:00.000Z', '2026-04-06T22:30:00.000Z', '2026-04-07T22:30:00.000Z'],
  },
  {
    // The clock went back from 01:00 to 00:00, where this range starts.
    change: 'a repeated midnight',
    timeZone: 'Atlantic/Azores',
    expression: '30 0 * * *',
    range: ['2026-10-25T01:00:00Z', '2026-10-27T00:00:00Z'],
    fires: ['2026-10-26T01:30:00.000Z'],
  },
  {
    // March 27 has no 23:00, and cron-parser 5 skips that whole day.
    change: 'a day without its last hour',
    timeZone: 'America/Nuuk',
    expression: '0 2,22 * * *',
    range: ['2027-03-26T02:00:00Z', '2027-03-28T01:00:00Z'],
    fires: [
      '2027-03-26T04:00:00.000Z',
      '2027-03-27T00:00:00.000Z',
      '2027-03-27T04:00:00.000Z',
      '2027-03-28T00:00:00.000Z',
    ],
  },
]

for (const { change, timeZone, expression, range, fires } of corrected)
  test(`${change} keeps the fires of cron-parser 4.9.0 (${timeZone})`, () => {
    assert.deepEqual(
      cronOccurrencesInRange(expression, new Date(range[0]), new Date(range[1]), timeZone).map(
        (date) => date.toISOString(),
      ),
      fires,
    )
  })
