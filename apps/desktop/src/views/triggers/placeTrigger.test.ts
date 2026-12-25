import assert from 'node:assert/strict'
import test from 'node:test'

import { triggerSchedule } from '../../components/agent/panel/triggerSchedule.ts'
import { calendarOccurrences } from '../../mexerica/calendar/calendarData.ts'
import { scheduleSummary } from './cron.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'

const place = (event: string): AgentTrigger => ({
  id: 'a'.repeat(24),
  userId: 'person',
  name: 'Lights',
  triggerType: 'place',
  place: { event },
  messageTemplate: 'Turn on the lights',
  enabled: true,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
})

test('an automation by place says whether it waits for an arrival, and never a webhook', () => {
  assert.equal(scheduleSummary(place('arrive')), 'When you arrive at a place')
  assert.equal(triggerSchedule(place('leave'), 'UTC'), 'When you leave a place')
})

test('the calendar shows the last time it ran', () => {
  const at = (day: string) => new Date(`2026-12-${day}T00:00:00Z`)
  const ran = { ...place('arrive'), lastRunAt: '2026-12-22T19:00:00Z' }

  assert.deepEqual(
    calendarOccurrences([ran], at('20'), at('27'), at('23')).map(({ status, start }) => [
      status,
      start.toISOString(),
    ]),
    [['started', '2026-12-22T19:00:00.000Z']],
  )
})

test('the calendar opens with one inside, and gives it no time to come', () => {
  const at = (day: string) => new Date(`2026-12-${day}T00:00:00Z`)
  const { lastFiredAt: _none, ...never } = place('arrive')

  assert.equal(
    JSON.stringify(calendarOccurrences([never], at('20'), at('27'), at('23'))).includes('upcoming'),
    false,
  )
})
