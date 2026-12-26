import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { QueryClient } from '@tanstack/react-query'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'

mock.module('../../api.ts', { namedExports: { api: {} } })
const { anomalyReasonLabel, calendarOccurrences, calendarQuery, occurrenceLabel } =
  await import('./calendarData.ts')
const { groupUpcoming } = await import('./upcoming.ts')
const { calendarDetail } = await import('./calendarDetail.ts')

const trigger: AgentTrigger = {
  id: 'daily',
  name: 'Daily report',
  userId: 'viewer',
  teamId: 'alpha',
  targetSessionId: 'bot-a',
  triggerType: 'cron',
  cronExpression: '30 2 * * *',
  timeZone: 'America/Sao_Paulo',
  enabled: true,
  messageTemplate: '',
  createdAt: '2026-11-12T10:00:00Z',
  updatedAt: '2026-11-12T10:00:00Z',
}

test('upcoming groups only remaining executions, keeping the next occurrence and its details', () => {
  const now = new Date('2026-12-01T14:55:00Z')
  const active = { ...trigger, cronExpression: '*/5 * * * *', lastFiredAt: now.toISOString() }
  const paused = { ...active, id: 'paused', enabled: false }
  const missed = { ...trigger, id: 'missed', missedRunAt: '2026-12-01T05:30:00Z' }
  const end = new Date('2026-12-01T15:11:00Z')
  const rows = calendarOccurrences([active, paused, missed], new Date('2026-12-01'), end, now)
  const groups = groupUpcoming(rows, now)

  assert.equal(groups.length, 1)
  assert.equal(groups[0].count, 3)
  assert.equal(groups[0].row.start.toISOString(), '2026-12-01T15:00:00.000Z')
  assert.ok(rows.includes(groups[0].row), 'keeps the event opened by the existing details view')
  assert.equal(groupUpcoming(rows, end).length, 0)
})

test('open automation details outlast a projected run, but not deletion of the automation', () => {
  const day = new Date('2026-12-01T00:00:00Z')
  const end = new Date('2026-12-02T00:00:00Z')
  const [opened] = calendarOccurrences([trigger], day, end, day)
  const afterRun = calendarOccurrences([trigger], day, end, new Date('2026-12-01T06:00:00Z'))
  const days = new Map([['2026-12-01', afterRun]])

  assert.equal(afterRun.length, 0)
  const later = new Date('2026-12-01T06:00:00Z')

  assert.deepEqual(calendarDetail(days, [trigger], opened, later), opened)
  assert.equal(calendarDetail(days, [], opened, later), undefined)
  assert.equal(calendarDetail(days, [trigger], undefined, later), undefined)
})

test('rescheduling closes stale details before or after the original run', () => {
  const day = new Date('2026-12-01T00:00:00Z')
  const end = new Date('2026-12-02T00:00:00Z')
  const daily = { ...trigger, cronExpression: '0 21 * * *', timeZone: 'UTC' }
  const rescheduled = { ...daily, cronExpression: '0 22 * * *' }
  const [opened] = calendarOccurrences([daily], day, end, day)

  for (const now of [day, new Date('2026-12-01T21:01:00Z')]) {
    const rows = calendarOccurrences([rescheduled], day, end, now)

    assert.equal(rows[0].start.toISOString(), '2026-12-01T22:00:00.000Z')
    assert.equal(
      calendarDetail(new Map([['2026-12-01', rows]]), [rescheduled], opened, now),
      undefined,
    )
  }
})

test('pausing updates the grid detail and closes it in the upcoming list', () => {
  const day = new Date('2026-12-01T00:00:00Z')
  const end = new Date('2026-12-02T00:00:00Z')
  const [opened] = calendarOccurrences([trigger], day, end, day)
  const paused = { ...trigger, enabled: false }
  const rows = calendarOccurrences([paused], day, end, day)
  const upcoming = groupUpcoming(rows, day).map(({ row }) => row)

  assert.equal(
    calendarDetail(new Map([['2026-12-01', rows]]), [paused], opened, day)?.status,
    'paused',
  )
  assert.equal(
    calendarDetail(new Map([['2026-12-01', upcoming]]), [paused], opened, day),
    undefined,
  )
  assert.equal(calendarDetail(new Map(), [paused], opened, end), undefined)
})

test('uses the stored cron zone while rendering the instant on the viewer’s day', () => {
  const start = new Date('2026-12-01T00:00:00Z')
  const rows = calendarOccurrences([trigger], start, new Date('2026-12-02T00:00:00Z'), start)

  assert.equal(rows.length, 1)
  assert.equal(rows[0].start.toISOString(), '2026-12-01T05:30:00.000Z')

  const viewerClock = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    dateStyle: 'short',
    timeStyle: 'short',
  })

  assert.equal(viewerClock.format(rows[0].start), '11/30/26, 9:30 PM')
})

test('past entries come from recorded signals, not inferred cron results', () => {
  const rows = calendarOccurrences(
    [
      { ...trigger, missedRunAt: '2026-12-02T05:30:00Z', lastFiredAt: '2026-12-01T05:31:00Z' },
      { ...trigger, id: 'paused', enabled: false },
      { ...trigger, id: 'hook', triggerType: 'webhook', lastRunAt: '2026-12-02T08:00:00Z' },
      { ...trigger, id: 'expired', expiresAt: '2026-12-03T05:30:00Z' },
    ],
    new Date('2026-11-30T00:00:00Z'),
    new Date('2026-12-04T00:00:00Z'),
    new Date('2026-12-02T09:00:00Z'),
  )

  assert.deepEqual(rows.map((row) => row.status).sort(), [
    'missed',
    'paused',
    'scheduled',
    'started',
    'webhook',
  ])
  assert.ok(!rows.some((row) => row.trigger.id === 'expired'))
})

test('each missed run keeps its reason after a later run, and Run now keeps its own place', () => {
  const rows = calendarOccurrences(
    [
      {
        ...trigger,
        // The 3rd ran; missedRunAt was cleared by it, the history was not.
        lastFiredAt: '2026-12-03T05:30:20Z',
        runAnomalies: [
          {
            id: 'scheduled:2026-12-01T05:30:00.000Z',
            kind: 'scheduled',
            at: '2026-12-01T05:30:00.000Z',
            reason: 'did-not-run',
          },
          {
            id: 'manual:fire:m1',
            kind: 'manual',
            at: '2026-12-01T18:42:10.000Z',
            firedAt: '2026-12-01T18:42:10.000Z',
            reason: 'cut-off-after-tools',
          },
          {
            id: 'scheduled:2026-12-02T05:30:00.000Z',
            kind: 'scheduled',
            at: '2026-12-02T05:30:00.000Z',
            firedAt: '2026-12-02T05:30:20.000Z',
            reason: 'cut-off-after-tools',
          },
        ],
      },
    ],
    new Date('2026-11-30T00:00:00Z'),
    new Date('2026-12-04T00:00:00Z'),
    new Date('2026-12-03T09:00:00Z'),
  )
  const past = rows.filter((row) => row.status !== 'scheduled')

  assert.deepEqual(
    past.map((row) => [
      row.start.toISOString(),
      row.status,
      row.anomaly?.kind,
      row.anomaly?.reason,
    ]),
    [
      ['2026-12-01T05:30:00.000Z', 'missed', 'scheduled', 'did-not-run'],
      ['2026-12-01T18:42:10.000Z', 'missed', 'manual', 'cut-off-after-tools'],
      ['2026-12-02T05:30:00.000Z', 'missed', 'scheduled', 'cut-off-after-tools'],
      ['2026-12-03T05:30:20.000Z', 'started', undefined, undefined],
    ],
  )
  assert.equal(new Set(past.map((row) => row.key)).size, past.length)
  assert.equal(past[0].key, 'daily:anomaly:scheduled:2026-12-01T05:30:00.000Z')
  assert.equal(anomalyReasonLabel(past[0]), 'Did not start')
  assert.equal(
    anomalyReasonLabel(past[2]),
    'Stopped after using tools. Check what it did before running it again.',
  )
  assert.match(occurrenceLabel(past[1]), /Manual run/)
})

test('the calendar explains a skipped check when the owner receives its reason', () => {
  const at = '2026-12-01T05:30:00.000Z'

  for (const readsDrop of ['target_busy', 'check_not_standing'] as const) {
    const [row] = calendarOccurrences(
      [
        {
          ...trigger,
          runAnomalies: [{ id: 'one', kind: 'scheduled', at, reason: 'did-not-run', readsDrop }],
        },
      ],
      new Date('2026-12-01T00:00:00Z'),
      new Date('2026-12-02T00:00:00Z'),
      new Date('2026-12-02T09:00:00Z'),
    )

    assert.equal(
      anomalyReasonLabel(row),
      readsDrop === 'target_busy'
        ? 'Did not start. The conversation was busy.'
        : 'Did not start. The check or permission was no longer valid.',
    )
  }
})

test('missedRunAt shows once: by itself from an older server, inside the history otherwise', () => {
  const window = [
    new Date('2026-11-30T00:00:00Z'),
    new Date('2026-12-04T00:00:00Z'),
    new Date('2026-12-03T09:00:00Z'),
  ] as const
  const legacy = calendarOccurrences(
    [{ ...trigger, missedRunAt: '2026-12-02T05:30:00Z' }],
    ...window,
  ).filter((row) => row.status === 'missed')

  assert.equal(legacy.length, 1)
  assert.equal(legacy[0].anomaly, undefined)
  assert.equal(anomalyReasonLabel(legacy[0]), 'Reason not recorded')

  // A dropped fire sets missedRunAt to when it arrived; the history pins it to its slot.
  const current = calendarOccurrences(
    [
      {
        ...trigger,
        missedRunAt: '2026-12-02T05:30:20.000Z',
        runAnomalies: [
          {
            id: 'scheduled:2026-12-02T05:30:00.000Z',
            kind: 'scheduled',
            at: '2026-12-02T05:30:00.000Z',
            firedAt: '2026-12-02T05:30:20.000Z',
            reason: 'did-not-run',
          },
        ],
      },
    ],
    ...window,
  ).filter((row) => row.status === 'missed')

  assert.deepEqual(
    current.map((row) => row.start.toISOString()),
    ['2026-12-02T05:30:00.000Z'],
  )
})

test('one loss is one row beside its start, however the server last wrote its marker', () => {
  const slot = {
    id: 'scheduled:2026-12-02T05:30:00.000Z',
    kind: 'scheduled' as const,
    at: '2026-12-02T05:30:00.000Z',
    firedAt: '2026-12-02T05:55:00.123Z',
    reason: 'cut-off-after-tools' as const,
  }
  const project = (missedRunAt: string) =>
    calendarOccurrences(
      [{ ...trigger, lastFiredAt: '2026-12-02T05:55:00.123Z', missedRunAt, runAnomalies: [slot] }],
      new Date('2026-12-02T00:00:00Z'),
      new Date('2026-12-03T00:00:00Z'),
      new Date('2026-12-02T09:00:00Z'),
    )
      .filter((row) => row.status !== 'scheduled')
      .map((row) => [row.start.toISOString(), row.status, row.anomaly?.reason])

  // The sweep's marker (the slot), or the cut-off's after a success (when its fire arrived).
  for (const marker of ['2026-12-02T05:30:00.000Z', '2026-12-02T05:55:00.123Z'])
    assert.deepEqual(project(marker), [
      ['2026-12-02T05:30:00.000Z', 'missed', 'cut-off-after-tools'],
      ['2026-12-02T05:55:00.123Z', 'started', undefined],
    ])
  // A marker no entry names is a loss the history does not hold, read with no reason.
  assert.deepEqual(project('2026-12-02T05:55:00.124Z').length, 3)
})

test('a refreshed signal cannot reuse the key of an older occurrence', () => {
  const start = new Date('2026-12-01T00:00:00Z')
  const end = new Date('2026-12-03T00:00:00Z')
  const read = (lastFiredAt: string) =>
    calendarOccurrences([{ ...trigger, lastFiredAt }], start, end, end)[0].key

  assert.equal(read('2026-12-01T05:31:00Z'), read('2026-12-01T02:31:00-03:00'))
  assert.notEqual(read('2026-12-01T05:31:00Z'), read('2026-12-02T05:31:00Z'))
})

test('reads the active team explicitly and isolates stale reads by team and account', async () => {
  const client = new QueryClient()
  const calls: string[] = []
  const beta = { ...trigger, teamId: 'beta', name: 'Beta report' }
  const pending = Promise.withResolvers<AgentTrigger[]>()
  const alphaRead = (teamId: string) => {
    calls.push(teamId)

    return pending.promise
  }
  const betaRead = async (teamId: string) => {
    calls.push(teamId)

    return [trigger, beta, { ...trigger, teamId: undefined }, { ...beta, userId: 'other' }]
  }

  try {
    const alphaQuery = calendarQuery('alpha', 'viewer', alphaRead)
    const betaQuery = calendarQuery('beta', 'viewer', betaRead)
    const first = client.fetchQuery(alphaQuery)

    assert.deepEqual(await client.fetchQuery(betaQuery), [beta])
    pending.resolve([trigger])
    await first
    assert.deepEqual(client.getQueryData(betaQuery.queryKey), [beta])
    assert.deepEqual(client.getQueryData(alphaQuery.queryKey), [trigger])
    assert.equal(
      client.getQueryData(calendarQuery('alpha', 'someone-else', alphaRead).queryKey),
      undefined,
    )
    assert.deepEqual(calls, ['alpha', 'beta'])
  } finally {
    client.clear()
  }
})
