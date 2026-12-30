import assert from 'node:assert/strict'

import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import { atlasError } from '../../api/errors'

import type { AgentPersistedMessage } from '../../api'
import type {
  AgentTrigger,
  RoutineAgendaChoice,
  RoutineAgendaOffer,
  UpdateAgentTriggerInput,
} from '../../api/agent-trigger-types'

const dom = new Window()
const globals: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis)) globals[key] = Reflect.get(dom, key)
}
for (const [key, value] of Object.entries(globals)) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

notifyManager.setScheduler(queueMicrotask)

const schedule = '0 9 * * 1'
const run: AgentTrigger = {
  id: 'inventory',
  name: 'Check inventory',
  enabled: true,
  teamId: 'team',
  userId: 'ana',
  triggerType: 'cron',
  targetSessionId: 'bot',
  cronExpression: schedule,
  timeZone: 'UTC',
  messageTemplate: 'List stock',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
} as AgentTrigger
let reads = 0
let denied = false
let rows: AgentTrigger[] = []
const writes: RoutineAgendaChoice[] = []
const chosenChats: string[] = []
const updates: UpdateAgentTriggerInput[] = []
let model: RoutineAgendaOffer = { state: 'available' }
let unsupported = false
const opened: string[] = []

mock.module('../../api', () => ({
  api: {
    agentListTriggers: async () => {
      reads += 1
      if (denied) throw new Error('denied')

      return rows
    },
    readRoutineAgenda: async (_team: string, channel: string, bot: string) => {
      if (unsupported) throw atlasError({ code: 'invalid_id', message: 'Invalid triggerId' })
      assert.equal(bot, 'bot')
      if (model.state === 'created' && model.trigger.targetSessionId !== channel)
        return { state: 'unavailable' }

      return model
    },
    chooseRoutineAgenda: async (
      _team: string,
      channel: string,
      bot: string,
      input: RoutineAgendaChoice,
    ) => {
      assert.equal(bot, 'bot')
      assert.notEqual(channel, bot)
      chosenChats.push(channel)
      writes.push(input)
      if (input.action === 'decline') {
        model = { state: 'closed' }

        return model
      }

      const existing = rows.find((row) => row.messageTemplate === input.legacyInstructions)

      if (existing) {
        model = { state: 'existing', triggerId: existing.id }

        return model
      }
      model = {
        state: 'created',
        trigger: {
          ...run,
          id: 'proposal',
          targetSessionId: channel,
          enabled: false,
          routineAgenda: 'review',
          configRevision: 1,
          name: input.name,
          canManage: true,
        },
      }

      return model
    },
    agentUpdateTrigger: async (id: string, patch: UpdateAgentTriggerInput) => {
      updates.push(patch)
      if (model.state !== 'created' || model.trigger.id !== id) throw new Error('Missing proposal')
      if (model.trigger.configRevision !== patch.configRevision)
        throw atlasError({ code: 'trigger_changed', message: 'Review the schedule again' })
      const next: AgentTrigger = {
        ...model.trigger,
        enabled: patch.enabled ?? false,
        routineAgenda: patch.routineAgendaDecision === 'accept' ? 'accepted' : 'review',
        configRevision: (patch.configRevision ?? 0) + 1,
      }

      model = { state: 'created', trigger: next }

      return next
    },
  },
}))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'ana' }) }))
mock.module('../../components/ui/toast', () => ({
  toastManager: { close: () => {} },
  toast: { success: () => {}, error: () => {}, apiError: () => {} },
}))
mock.module('../../lib/botDetailsPanel', () => ({
  showBotTrigger: (_bot: string, id: string) => opened.push(id),
}))

const { createRoot } = await import('react-dom/client')
const { useAgendaSuggestion } = await import('./useAgendaSuggestion')
const { agendaSuggestion, upcomingAgenda } = await import('./agenda')
const ask = 'Show my next automations'
const instructions =
  'Summarize my automation agenda for the next seven days in this conversation. Read the schedule only.'
const scope = { botId: 'bot', botName: 'Berga', teamId: 'team', userId: 'ana' }
const now = new Date()
const sentAt = now.toISOString()

function post(id: string, type: 'agent' | 'user', text: string): AgentPersistedMessage {
  return {
    id,
    role: type === 'agent' ? 'assistant' : 'user',
    metadata: {
      version: 1,
      sender: { type, id: type === 'agent' ? 'bot' : 'ana', displayName: type },
      sentAt,
      source: type === 'agent' ? 'agent.thread' : 'nuphos',
      ...(type === 'agent' ? { sourceSessionId: 'bot' } : {}),
    },
    parts: [{ type: 'text', text }],
  }
}

const cases = [
  post('1', 'user', ask),
  post('2', 'agent', 'Here is the agenda.'),
  post('3', 'user', ask),
  post('4', 'agent', 'Here is the updated agenda.'),
]

beforeEach(() => {
  reads = 0
  denied = false
  rows = [run, { ...run, id: 'other', name: 'Other team', teamId: 'different' }]
  writes.length = 0
  chosenChats.length = 0
  updates.length = 0
  model = { state: 'available' }
  unsupported = false
  opened.length = 0
})

function View({ channelId }: { channelId: string }) {
  return useAgendaSuggestion({ ...scope, channelId, messages: cases, enabled: true })
}

async function mount(channelId: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = document.createElement('div')

  document.body.append(container)
  const root = createRoot(container)
  const draw = (id: string) =>
    act(async () =>
      root.render(
        createElement(QueryClientProvider, { client }, createElement(View, { channelId: id })),
      ),
    )

  await draw(channelId)
  await settle()

  return {
    draw,
    close: async () => {
      await act(async () => root.unmount())
      client.clear()
      container.remove()
    },
  }
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 45)))
const buttons = () => Array.from(document.body.querySelectorAll<HTMLButtonElement>('button'))
const press = async (label: string, twice = false) => {
  const button = buttons().find((one) => one.textContent === label)

  assert.ok(button, document.body.textContent ?? 'no button')
  await act(async () => {
    button.click()
    if (twice) button.click()
  })
  await settle()
}

test('two answered and matching requests in this Bot chat qualify, across case and punctuation', () => {
  const read = (messages: AgentPersistedMessage[], bot = 'bot') =>
    agendaSuggestion(messages, 'ana', bot, ask, now)

  assert.equal(read(cases), '3')
  assert.equal(read(cases, 'another-bot'), null)
  assert.equal(read(cases.slice(0, 3)), null)
  assert.equal(read([cases[0], cases[1], post('5', 'user', 'Run my automations'), cases[3]]), null)
  assert.equal(
    read([cases[0], cases[1], post('5', 'user', 'SHOW MY NEXT AUTOMATIONS!'), cases[3]]),
    '5',
  )
})

test('the agenda reads only current team and account cron runs', () => {
  const next = upcomingAgenda(
    [run, { ...run, userId: 'other' }, { ...run, teamId: 'other' }, { ...run, enabled: false }],
    'ana',
    'team',
    new Date('2026-12-27T11:00:00Z'),
  )

  assert.deepEqual(
    next.map((row) => [row.name, row.start.toISOString()]),
    [['Check inventory', '2026-12-28T09:00:00.000Z']],
  )
})

test('the preview reads the calendar only after confirmation and preparing the proposal leaves it off', async () => {
  const app = await mount('trial')

  try {
    assert.equal(reads, 0)
    await press('Try once')
    assert.equal(reads, 0)
    await press('Read schedule')
    assert.equal(reads, 1)
    assert.equal(writes.length, 0)
    assert.match(document.body.textContent ?? '', /Check inventory/)
    assert.doesNotMatch(document.body.textContent ?? '', /Other team/)
    await press('Review schedule', true)
    assert.match(document.body.textContent ?? '', /Next run:/)
    assert.match(document.body.textContent ?? '', /ResponsibleBerga/)
    assert.match(document.body.textContent ?? '', /DestinationThis conversation/)
    assert.equal(writes.length, 1)
    assert.deepEqual(chosenChats, ['trial'])
    assert.equal(updates.length, 0)
    const state = model as RoutineAgendaOffer

    assert.equal(state.state === 'created' && state.trigger.enabled, false)
  } finally {
    await app.close()
  }
})

test('a denied preview offers a retry and a stale window must review the latest schedule', async () => {
  const app = await mount('fail')

  try {
    denied = true
    await press('Try once')
    await press('Read schedule')
    assert.ok(!buttons().some(({ textContent }) => textContent === 'Review schedule'))
    assert.equal(writes.length, 0)
    denied = false
    await press('Try again')
    await press('Review schedule')
    const state = model as RoutineAgendaOffer

    assert.ok(state.state === 'created')
    model = {
      state: 'created',
      trigger: { ...state.trigger, configRevision: 2, cronExpression: '30 11 * * 5' },
    }
    await press('Activate routine')
    assert.match(document.body.textContent ?? '', /The schedule changed/)
    assert.match(document.body.textContent ?? '', /Previous schedule:.*09:00/)
    assert.match(document.body.textContent ?? '', /11:30/)
    assert.deepEqual(updates, [
      { enabled: true, routineAgendaDecision: 'accept', configRevision: 1 },
    ])
    await press('Activate routine', true)
    assert.equal(updates.length, 2)
    assert.equal(updates[1]?.configRevision, 2)
    assert.doesNotMatch(document.body.textContent ?? '', /Activate routine/)
  } finally {
    await app.close()
  }
})

test('a matching manual routine opens the existing one from the preview', async () => {
  const app = await mount('existing')

  try {
    await press('Try once')
    await press('Read schedule')
    rows = [{ ...run, id: 'same', messageTemplate: instructions }]
    await press('Review schedule')
    assert.equal(updates.length, 0)
    assert.deepEqual(opened, ['same'])
  } finally {
    await app.close()
  }
})

test('the offer requires server support and a persisted dismissal survives reopening', async () => {
  unsupported = true
  const oldServer = await mount('old-server')

  assert.equal(buttons().length, 0)
  await oldServer.close()
  unsupported = false
  const first = await mount('one')

  await press("Don't suggest in this conversation")
  await first.close()
  const second = await mount('one')

  try {
    assert.equal(buttons().length, 0)
    assert.deepEqual(writes, [{ action: 'decline' }])
    assert.equal(reads + updates.length, 0)
  } finally {
    await second.close()
  }
})

test('changing the visible conversation does not carry the previous review with it', async () => {
  const app = await mount('origin')

  try {
    await press('Try once')
    await press('Read schedule')
    await press('Review schedule')
    assert.ok(buttons().some(({ textContent }) => textContent === 'Activate routine'))
    await app.draw('another-conversation')
    await settle()
    assert.equal(buttons().length, 0)
    await app.draw('origin')
    await settle()
    assert.ok(buttons().some(({ textContent }) => textContent === 'Activate routine'))
    assert.equal(updates.length, 0)
  } finally {
    await app.close()
  }
})

test('trial uses the viewer calendar, skips same-day repeats and never borrows another account', () => {
  const date = new Date('2026-11-01T03:10:00Z')
  const timed = cases.map((item, i) => ({
    ...item,
    metadata: {
      ...(item.metadata as object),
      sentAt: i < 2 ? '2026-11-01T02:59:00Z' : date.toISOString(),
    },
  }))
  const read = (zone: string, who = 'ana') => agendaSuggestion(timed, who, 'bot', ask, date, zone)

  assert.equal(read('UTC'), null)
  assert.equal(read('America/Sao_Paulo'), '3')
  assert.equal(read('America/Sao_Paulo', 'other'), null)
  assert.equal(
    agendaSuggestion([...timed, ...timed.slice(2)], 'ana', 'bot', ask, date, 'America/Sao_Paulo'),
    '3',
  )
})

test('trial dismissal silences the intent, not other agents, without reading or scheduling', async () => {
  const key = 'mexerica.agenda.distinctDays.ana'
  const quiet = JSON.stringify(['agenda-quiet-until', 'team', 'ana', 'bot'])
  const prev = cases[0]

  localStorage.setItem(key, '1')
  cases[0] = {
    ...prev,
    metadata: {
      ...(prev.metadata as object),
      sentAt: new Date(Date.now() - 2 * 86400000).toISOString(),
    },
  }
  const app = await mount('trial')

  try {
    await press('Dismiss')
    assert.ok(Number(localStorage.getItem(quiet)) > Date.now() + 13 * 86400000)
    assert.equal(
      localStorage.getItem(JSON.stringify(['agenda-quiet-until', 'team', 'ana', 'other'])),
      null,
    )
    await app.draw('trial-2')
    assert.ok(!buttons().some((b) => b.textContent === 'Try once'))
    assert.equal(reads + writes.length, 0)
  } finally {
    cases[0] = prev
    localStorage.removeItem(quiet)
    localStorage.removeItem(key)
    await app.close()
  }
})
