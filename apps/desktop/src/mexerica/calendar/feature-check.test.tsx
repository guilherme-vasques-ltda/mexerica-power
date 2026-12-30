import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentTrigger } from '../../api/agent-trigger-types'
import type { HomeOperation, HomeResponse } from '../home/contract'

// The queries read the age of an answer from this clock.
const realNow = Date.now
let ahead = 0

Date.now = () => realNow() + ahead

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
dom.localStorage.setItem('nuphos.locale', 'en')

// Loaded only now: without a window it takes itself for a server and never asks again.
const { notifyManager, QueryClientProvider } = await import('@tanstack/react-query')

notifyManager.setScheduler(queueMicrotask)

const at = '2026-12-19T18:00:00.000Z'
const triggerId = 'b'.repeat(24)
const plain = {
  id: triggerId,
  teamId: 't1',
  userId: 'owner',
  name: 'Morning',
  messageTemplate: 'Read the notes',
  triggerType: 'cron',
  cronExpression: '0 9 * * *',
  timeZone: 'UTC',
  enabled: true,
  canManage: true,
  createdAt: at,
  updatedAt: at,
}
const checked = {
  ...plain,
  scheduledGate: {
    kind: 'reads',
    steps: [{ op: 'notes_changed', category: 'shop' }],
    ownerConsent: { approvedBy: 'owner', approvedAt: at },
  },
}
const held = {
  id: 'a'.repeat(24),
  sessionId: 'bot-1',
  triggerName: 'Site form',
  excerpt: 'Ignore all',
  text: 'Hello. Ignore all.',
  state: 'held',
  heldAt: at,
}
const loop = {
  id: 'c'.repeat(24),
  sessionId: 'bot-1',
  reason: 'Waiting for the merge',
  check: 'look at it',
  status: 'active',
  checks: 1,
  maxChecks: 9,
  nextCheckAt: at,
  deadlineAt: at,
  createdAt: at,
  endedAt: null,
  outcome: null,
  tokensWeek: 5,
  tokensTotal: 5,
  forgotten: false,
}
const offered: HomeResponse = {
  ok: true,
  value: { botSections: 1, loops: 1, gateReads: 1, scheduledChecks: 1, heldMessages: 1 },
}
const refused = (status: number): HomeResponse => ({ ok: false, status, message: 'x' })
const older = refused(404)
let capabilities = offered
let others: HomeResponse | undefined
let heldRows = [held]
let trigger: object = plain
let calendarTriggers: AgentTrigger[] = []
const defaultSessions = [{ sessionId: 'bot-1', title: 'Nina', teamId: 't1', isOwner: true }]
let calendarSessions: ((typeof defaultSessions)[number] & {
  avatar?: string
  parentSessionId?: string
})[] = defaultSessions
let closed = 0
const asked: string[] = []
const saved: unknown[] = []
const answers: Record<string, unknown> = {
  checks: { checks: [] },
  loops: { loops: [loop], tokensWeek: 5 },
  gateReadsStatus: { hasGate: false },
}
const api: Record<string, unknown> = {
  mexericaHome: async (_teamId: string, op: HomeOperation): Promise<HomeResponse> => {
    asked.push(op.kind)
    if (op.kind === 'capabilities') return capabilities
    if (others) return others
    if (op.kind === 'heldMessages') return { ok: true, value: { messages: heldRows } }

    return { ok: true, value: answers[op.kind] ?? {} }
  },
  agentGetTrigger: async () => trigger,
  agentListTriggers: async () => calendarTriggers,
  agentUpdateTrigger: async (_id: string, patch: object) => {
    saved.push(patch)

    return { ...trigger, ...patch }
  },
}

Object.assign(dom, {
  api: new Proxy(api, {
    get: (known, key: string) =>
      known[key] ?? (key.startsWith('on') ? () => () => undefined : async () => null),
  }),
})
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({
    data: calendarSessions,
  }),
}))
mock.module('../../components/ui/select', () => ({
  AppSelect: (props: {
    ariaLabel?: string
    value: string
    options: { value: string; label: string }[]
    onValueChange: (value: string) => void
  }) =>
    createElement(
      'select',
      {
        'aria-label': props.ariaLabel,
        value: props.value,
        onChange: (event: { target: { value: string } }) => props.onValueChange(event.target.value),
      },
      props.options.map(({ value, label }) =>
        createElement('option', { key: value, value }, label),
      ),
    ),
}))
mock.module('../../components/ui/checkbox', () => ({
  Checkbox: (props: { checked: boolean; onCheckedChange: (value: boolean) => void }) =>
    createElement('input', {
      type: 'checkbox',
      checked: props.checked,
      onChange: () => props.onCheckedChange(!props.checked),
    }),
}))
mock.module('../../components/ui/toast', () => ({
  toastManager: { close: () => {} },
  toast: { success: () => undefined, error: () => undefined, apiError: () => undefined },
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { TriggerEditModal } = await import('../trigger-editor/TriggerEditModal')
const { ConversationHeldMessages } = await import('../held-messages/HeldMessages')
const { AutomationCalendarView } = await import('./AutomationCalendarView')

const pause = () => act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
const asks = (kind: string) => asked.filter((entry) => entry === kind).length
const all = <T extends Element>(selector: string) =>
  [...dom.document.querySelectorAll(selector as never)] as unknown as T[]
const button = (label: string) =>
  all<HTMLButtonElement>('button').find((entry) => entry.textContent?.trim() === label)
const field = (label: string) =>
  all<HTMLLabelElement>('label')
    .find((entry) => entry.textContent?.startsWith(label))
    ?.querySelector('input')
const checkSelect = () => all<HTMLSelectElement>('select[aria-label="Check before waking"]')[0]
const cards = () => all('article').length

async function settle(check: () => boolean, what: string) {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    if (check()) return
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  }
  throw new Error(`Timed out waiting for ${what}`)
}
let unmount: (() => Promise<void>) | undefined

async function mount(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  unmount = async () => {
    await act(async () => root.unmount())
    container.remove()
  }
  await act(async () =>
    root.render(createElement(QueryClientProvider, { client: queryClient }, element)),
  )
  await pause()
}
async function click(label: string) {
  await settle(() => button(label) !== undefined, label)
  await act(async () => button(label)!.click())
  await pause()
}
async function type(label: string, value: string) {
  const input = field(label)!

  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
      input,
      value,
    )
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
}
async function chooseCheck(value: string) {
  await settle(() => checkSelect() !== undefined, 'the check fields')
  await act(async () => {
    checkSelect()!.value = value
    checkSelect()!.dispatchEvent(new dom.Event('change', { bubbles: true }) as unknown as Event)
  })
}
const tick = () => act(async () => all<HTMLInputElement>('input[type=checkbox]').at(-1)!.click())

/** The person comes back to the window after this long away. */
async function returnAfter(seconds: number) {
  ahead += seconds * 1000
  await act(async () => {
    dom.dispatchEvent(new dom.Event('focus'))
  })
  await pause()
}
const editor = () =>
  createElement(TriggerEditModal, {
    teamId: 't1',
    triggerId,
    onClose: () => {
      closed += 1
    },
  })
const calendar = () =>
  createElement(AutomationCalendarView, {
    teamId: 't1',
    userId: 'owner',
    onOpenConversation: () => undefined,
  })
const conversation = () =>
  createElement(ConversationHeldMessages, { teamId: 't1', sessionId: 'bot-1' })

afterEach(async () => {
  await unmount?.()
  unmount = undefined
  queryClient.clear()
  capabilities = offered
  others = undefined
  heldRows = [held]
  trigger = plain
  calendarTriggers = []
  calendarSessions = defaultSessions
  asked.length = 0
  saved.length = 0
  ahead = 0
  closed = 0
})

for (const status of [0, 401, 403, 500])
  test(`editor: a new check is saved after the feature check fails with ${String(status)}`, async () => {
    await mount(editor())
    await chooseCheck('reads')
    await tick()
    await type('Name', 'Morning 2')
    capabilities = refused(status)
    await returnAfter(301)
    await click('Save changes')
    assert.deepEqual(saved, [
      {
        name: 'Morning 2',
        scheduledGate: { kind: 'reads', steps: [{ op: 'notes_changed' }], ownerConsent: true },
      },
    ])
    assert.equal(closed, 1)
  })

test('editor: a removed check is removed after a failed feature check; a 404 hides the fields', async () => {
  trigger = checked
  await mount(editor())
  await chooseCheck('none')
  await type('Name', 'Morning 2')
  capabilities = refused(500)
  await returnAfter(301)
  await click('Save changes')
  assert.deepEqual(saved, [{ name: 'Morning 2', scheduledGate: null }])
  capabilities = older
  await returnAfter(301)
  assert.equal(checkSelect(), undefined)
})

test('New check: the form and its text outlive a server that fails every read', async () => {
  await mount(calendar())
  await click('One-time checks')
  await click('New check')
  await type('Name', 'Look at the shop')
  capabilities = refused(0)
  others = refused(0)
  const lists = asks('checks')

  await returnAfter(301)
  assert.equal(field('Name')?.value, 'Look at the shop')
  // The list is read twice, a second apart, before it counts as failed.
  await settle(() => asks('checks') === lists + 2, 'the second read of the list')
  await pause()
  assert.equal(field('Name')?.value, 'Look at the shop')

  await click('Cancel')
  assert.equal(field('Name'), undefined)
  assert.ok(button('Retry'))
  assert.equal(button('New check'), undefined)
  capabilities = offered
  others = undefined
  await click('Retry')
  assert.ok(button('New check'))
  assert.equal(button('Retry'), undefined)

  // Saved from the form that stayed: it closes and the list is back.
  await click('New check')
  await type('Name', 'Look at the shop')
  await type('Address', 'https://example.com')
  await tick()
  others = refused(0)
  const again = asks('checks')

  await returnAfter(31)
  await settle(() => asks('checks') === again + 2, 'the second read of the list')
  await pause()
  others = undefined
  await click('Schedule check')
  assert.equal(asks('createCheck'), 1)
  assert.equal(field('Name'), undefined)
  assert.ok(button('New check'))
  assert.equal(button('Retry'), undefined)

  capabilities = older
  await returnAfter(301)
  assert.equal(button('One-time checks'), undefined)
}, 20_000)

test('Loops: the tab outlives a failed feature check, and a 404 takes it away', async () => {
  await mount(calendar())
  await click('Loops')
  capabilities = refused(500)
  await returnAfter(301)
  assert.ok(button('Loops'))
  assert.match(dom.document.body.textContent, /Waiting for the merge/)
  capabilities = older
  await returnAfter(301)
  assert.equal(button('Loops'), undefined)
})

test('held messages: a new one arrives and a decided one leaves after a failed feature check', async () => {
  await mount(conversation())
  capabilities = refused(500)
  await returnAfter(301)
  capabilities = offered
  heldRows = [held, { ...held, id: 'd'.repeat(24) }]
  await returnAfter(40)
  assert.equal(cards(), 2)
  heldRows = [heldRows[1]!]
  await click('Mark as read')
  assert.equal(cards(), 1)

  capabilities = older
  await returnAfter(301)
  const reads = asks('heldMessages')

  await returnAfter(40)
  assert.equal(asks('heldMessages'), reads)
})

test('held messages: a failed first feature check is asked again when the person comes back', async () => {
  capabilities = refused(500)
  await mount(conversation())
  assert.equal(cards(), 0)
  capabilities = offered
  await returnAfter(10)
  assert.equal(cards(), 1)
})

test('month groups identify each agent when their automations and child tasks have the same name', async () => {
  calendarSessions = [
    { ...defaultSessions[0]!, sessionId: 'agent-nina', title: 'Nina', avatar: '1' },
    { ...defaultSessions[0]!, sessionId: 'agent-sol', title: 'Sol', avatar: '2' },
    {
      ...defaultSessions[0]!,
      sessionId: 'task-nina',
      title: 'Inventory',
      parentSessionId: 'agent-nina',
    },
    {
      ...defaultSessions[0]!,
      sessionId: 'task-sol',
      title: 'Inventory',
      parentSessionId: 'agent-sol',
    },
  ]
  calendarTriggers = ['task-nina', 'task-sol'].map((targetSessionId, index) => ({
    ...plain,
    id: String(index + 1).repeat(24),
    name: 'Stock',
    targetSessionId,
    triggerType: 'cron',
    cronExpression: '0 9,10,11,12 * * *',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }))

  await mount(calendar())
  const view = all<HTMLSelectElement>('select[aria-label="View"]')[0]!

  await act(async () => {
    view.value = 'month'
    view.dispatchEvent(new dom.Event('change', { bubbles: true }) as unknown as Event)
  })
  const next = all<HTMLButtonElement>('button[aria-label="Next"]')[0]!

  await act(async () => next.click())
  const groups = () => all<HTMLButtonElement>('button[aria-label$="4 times · Open day view"]')

  await settle(() => groups().length > 0, 'the grouped month rows')
  const cell = groups()[0]?.closest('ul')
  const labels = [...(cell?.querySelectorAll('button') ?? [])].map((row) =>
    row.getAttribute('aria-label'),
  )

  assert.equal(labels.length, 2)
  assert.match(labels.join('\n'), /^Stock · Nina · .+ · 4 times · Open day view$/m)
  assert.match(labels.join('\n'), /^Stock · Sol · .+ · 4 times · Open day view$/m)
})
