import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { QueryClient } from '@tanstack/react-query'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'

mock.module('../../api.ts', { namedExports: { api: {} } })
const { calendarOccurrences, calendarQuery } = await import('./calendarData.ts')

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
