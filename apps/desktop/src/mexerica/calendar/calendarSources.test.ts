import assert from 'node:assert/strict'
import { test } from 'node:test'

import { eventDotClasses } from '../../views/triggers/calendar/model.ts'

import { calendarSources, OTHER_SOURCE } from './calendarSources.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { AgentConversation } from '../../api/agent-types.ts'

type Row = Pick<AgentConversation, 'sessionId' | 'title' | 'kind' | 'group' | 'parentSessionId'>

const trigger = (id: string, targetSessionId?: string): AgentTrigger => ({
  id,
  name: id,
  userId: 'viewer',
  teamId: 'alpha',
  targetSessionId,
  triggerType: 'cron',
  cronExpression: '0 9 * * *',
  enabled: true,
  messageTemplate: '',
  createdAt: '2026-11-12T10:00:00Z',
  updatedAt: '2026-11-12T10:00:00Z',
})

const rows: Row[] = [
  { sessionId: 'ana', title: 'Ana' },
  { sessionId: 'bruno', title: 'Bruno' },
  { sessionId: 'task', title: 'Report task', parentSessionId: 'bruno' },
  { sessionId: 'sales', title: 'Sales', kind: 'channel' },
  { sessionId: 'crew', title: 'Crew', group: true, parentSessionId: 'ana' },
]
const conversations = new Map(rows.map((row) => [row.sessionId, row]))
const bots = new Set(['ana', 'bruno'])
const isBot = (row: Row) => bots.has(row.sessionId)

test('files each automation under its Bot, the Bot above its task, or its channel or group', () => {
  const triggers = [
    trigger('a1', 'ana'),
    trigger('a2', 'ana'),
    trigger('b1', 'task'),
    trigger('s1', 'sales'),
    trigger('c1', 'crew'),
    trigger('x1', 'gone'),
    trigger('x2'),
  ]
  const { sources, sourceOf } = calendarSources(triggers, conversations, isBot)

  assert.deepEqual(
    sources.map(({ key, kind, name, count }) => [key, kind, name, count]),
    [
      ['bot:ana', 'bot', 'Ana', 2],
      ['bot:bruno', 'bot', 'Bruno', 1],
      ['place:crew', 'place', 'Crew', 1],
      ['place:sales', 'place', 'Sales', 1],
      [OTHER_SOURCE, 'other', '', 2],
    ],
  )
  assert.equal(sourceOf(triggers[2]), 'bot:bruno')
  assert.equal(sourceOf(triggers[4]), 'place:crew')
  assert.equal(sourceOf(trigger('unknown', 'ana')), OTHER_SOURCE)
})

test('gives every listed source its own colour, and its events the same one', () => {
  const triggers = ['ana', 'bruno', 'task', 'sales', 'crew'].map((id) => trigger(id, id))
  const { sources, colorOf } = calendarSources(triggers, conversations, isBot)
  const dots = sources.map((source) => eventDotClasses(source.color, true))

  assert.equal(new Set(dots).size, sources.length)
  assert.equal(colorOf(triggers[2]), sources.find((source) => source.key === 'bot:bruno')?.color)
})

test('lists no source without automations', () => {
  assert.deepEqual(calendarSources([], conversations, isBot).sources, [])
})

test('offers Berga as an upcoming source without listing its private conversation', () => {
  const triggers: AgentTrigger[] = [
    { ...trigger('briefing', 'private-berga-chat'), targetBerga: true },
    trigger('another-briefing', 'missing-chat'),
    trigger('channel-briefing', 'sales'),
    trigger('bot-briefing', 'ana'),
  ]
  const { sources, sourceOf } = calendarSources(triggers, conversations, isBot)
  const upcoming = new Map(
    sources.filter(({ kind }) => kind === 'bot').map((source) => [source.key, source]),
  )

  assert.equal(conversations.has('private-berga-chat'), false)
  assert.equal(upcoming.get(sourceOf(triggers[0]))?.name, 'Berga')
  assert.equal(upcoming.get(sourceOf(triggers[0]))?.berga, true)
  assert.equal(upcoming.get(sourceOf(triggers[1])), undefined)
  assert.equal(upcoming.get(sourceOf(triggers[2])), undefined)
  assert.equal(upcoming.get(sourceOf(triggers[3]))?.name, 'Ana')
})
