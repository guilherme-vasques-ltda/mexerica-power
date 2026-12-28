// The person's own tasks and reminders on the calendar, through the real page, hook and query
// client: a read that got no answer keeps what is on screen, and a refusal hides it.
import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { HomeOperation, HomeResponse } from '../home/contract'
import type { Reply, Request } from '../personal-tasks/contract'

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

const today = new Date()
const pad = (value: number) => String(value).padStart(2, '0')
const date = `${String(today.getFullYear())}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`
const lateToday = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 50)
const task = (teamId: string) => ({
  id: 'task-1',
  rev: 1,
  title: `Buy flowers ${teamId}`,
  listId: 'inbox',
  priority: 'none',
  due: { date },
  completedAt: null,
})
const reminder = {
  id: 'r1',
  sessionId: 'bot-1',
  text: 'Call the dentist',
  dueAt: lateToday.toISOString(),
  kind: 'text',
  status: 'pending',
}
const signs = { personalTasks: true, version: 1, features: ['blocks'] }

/** The status each read answers with; none when it works. */
let failing: { capability?: number; snapshot?: number; reminders?: number } = {}
const asked: string[] = []
/** The time set aside that the server keeps, and each change it took. */
let reserved: object[] = []
const changes: string[] = []
/** What the reads of the tasks wait for. */
let hold = Promise.resolve()
let release = () => {}
const reservation = {
  id: 'block-1',
  rev: 1,
  taskId: 'task-1',
  instant: lateToday.toISOString(),
  minutes: 60,
  status: 'open',
}
const api: Record<string, unknown> = {
  apiUrlSync: () => 'https://server.test',
  mexericaHome: async (_teamId: string, op: HomeOperation): Promise<HomeResponse> => {
    if (op.kind !== 'reminders') return { ok: false, status: 404, message: 'x' }
    asked.push('reminders')
    if (failing.reminders !== undefined)
      return { ok: false, status: failing.reminders, message: 'x' }

    return { ok: true, value: { reminders: [reminder] } }
  },
  mexericaPersonalTasks: async (scope: { teamId: string }, op: Request): Promise<Reply> => {
    asked.push(op.kind)
    if (op.kind === 'apply') {
      changes.push(op.operation.kind)
      reserved = op.operation.kind === 'block.create' ? [...reserved, reservation] : []

      return { ok: true, value: {} }
    }
    await hold
    const status = op.kind === 'capability' ? failing.capability : failing.snapshot

    if (status !== undefined) return { ok: false, status }

    return {
      ok: true,
      value:
        op.kind === 'capability'
          ? signs
          : { items: [task(scope.teamId)], lists: [], blocks: reserved },
    }
  },
  agentListTriggers: async () => {
    asked.push('triggers')

    return []
  },
}
const errors: string[] = []

Object.assign(dom, {
  api: new Proxy(api, {
    get: (known, key: string) =>
      known[key] ?? (key.startsWith('on') ? () => () => undefined : async () => null),
  }),
})
mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({ data: [] }),
}))
mock.module('../../components/ui/toast', () => ({
  toastManager: { close: () => {} },
  toast: {
    success: () => undefined,
    error: (title: string) => errors.push(title),
    apiError: (title: string) => errors.push(title),
  },
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { AutomationCalendarView } = await import('./AutomationCalendarView')

const pause = () => act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
const page = () => dom.document.body.textContent ?? ''
const shows = () => ({
  task: page().includes('Buy flowers team-a'),
  reminder: page().includes('Call the dentist'),
})
const both = { task: true, reminder: true }
const neither = { task: false, reminder: false }
let unmount: (() => Promise<void>) | undefined

async function mount(teamId = 'team-a', userId = 'ana') {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const render = (team: string, user: string) =>
    act(async () =>
      root.render(
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(AutomationCalendarView, {
            key: JSON.stringify([team, user]),
            teamId: team,
            userId: user,
            onOpenConversation: () => undefined,
          }),
        ),
      ),
    )

  unmount = async () => {
    await act(async () => root.unmount())
    container.remove()
  }
  await render(teamId, userId)
  await pause()

  return async (team: string, user: string) => {
    await render(team, user)
    await pause()
  }
}

/** The next read: the person comes back a minute later, when every answer is old. */
async function readAgain() {
  ahead += 61_000
  await act(async () => {
    dom.dispatchEvent(new dom.Event('focus'))
  })
  await pause()
}

const all = (status: number) => ({ capability: status, snapshot: status, reminders: status })

afterEach(async () => {
  await unmount?.()
  unmount = undefined
  queryClient.clear()
  failing = {}
  asked.length = 0
  reserved = []
  changes.length = 0
  hold = Promise.resolve()
  errors.length = 0
  ahead = 0
})

for (const status of [0, 408, 429, 500, 502])
  test(`a read that fails with ${String(status)} keeps the tasks and reminders on screen`, async () => {
    await mount()
    assert.deepEqual(shows(), both)
    failing = all(status)
    asked.length = 0
    await readAgain()
    assert.deepEqual(shows(), both)
    // Asked once each, with no second try and no message.
    assert.deepEqual([...asked].sort(), ['capability', 'reminders', 'snapshot', 'triggers'])
    assert.deepEqual(errors, [])
    failing = {}
    await readAgain()
    assert.deepEqual(shows(), both)
  })

for (const failed of [{ capability: 0 }, { snapshot: 0 }])
  test(`time being set aside for a task survives a failed ${Object.keys(failed)[0]} read`, async () => {
    const button = (text: string) =>
      [...dom.document.querySelectorAll('button')].find((entry) =>
        entry.textContent?.includes(text),
      )

    await mount()
    await act(async () => button('Buy flowers team-a')!.click())
    await pause()
    await act(async () => button('Reserve time')!.click())
    assert.ok(button('Cancel'))
    failing = failed
    await readAgain()
    assert.ok(button('Cancel'), 'the form is still open')
  })

const labelled = (label: string) =>
  [...dom.document.querySelectorAll('[role="dialog"] button')].filter(
    (entry) => (entry.getAttribute('aria-label') ?? entry.textContent) === label,
  ) as unknown as HTMLButtonElement[]
const press = async (label: string) => {
  await act(async () => labelled(label)[0]!.click())
  await pause()
}
const openTask = async () => {
  await act(async () =>
    [...dom.document.querySelectorAll('button')]
      .find((entry) => entry.textContent?.includes('Buy flowers team-a'))!
      .click(),
  )
  await pause()
}
const focused = () => dom.document.activeElement as unknown as HTMLElement
const outOfDate = () => page().includes('This list may be out of date. Refresh it before saving.')

for (const [name, before, change, after] of [
  ['set aside', [], 'block.create', 1],
  ['removed', [reservation], 'block.delete', 0],
] as const)
  test(`time ${name} while the next read fails says so, and nothing else is saved until it is read`, async () => {
    reserved = [...before]
    await mount()
    await openTask()
    assert.equal(labelled('Remove reserved time').length, before.length)
    assert.equal(outOfDate(), false)
    if (change === 'block.create') await press('Reserve time')
    failing = { snapshot: 503 }
    await press(change === 'block.create' ? 'Reserve time' : 'Remove reserved time')
    assert.deepEqual(changes, [change])
    assert.ok(outOfDate())
    assert.equal(labelled('Reserve time')[0]?.disabled, true)
    for (const button of labelled('Remove reserved time')) assert.equal(button.disabled, true)

    // Still failing: it stays blocked.
    await press('Try again')
    assert.ok(outOfDate())
    assert.equal(labelled('Reserve time')[0]?.disabled, true)

    failing = {}
    await press('Try again')
    assert.equal(outOfDate(), false)
    assert.equal(labelled('Reserve time')[0]?.disabled, false)
    assert.equal(labelled('Remove reserved time').length, after)
    assert.deepEqual(changes, [change])
  })

/** Opens the task with the notice up and the keyboard on its button. */
async function onTryAgain() {
  await mount()
  await openTask()
  failing = { snapshot: 503 }
  await readAgain()
  assert.ok(outOfDate())
  labelled('Try again')[0]!.focus()
  assert.equal(focused(), labelled('Try again')[0])
}

test('Try again keeps the focus while it reads and after it fails, and works again', async () => {
  await onTryAgain()
  const button = labelled('Try again')[0]!

  hold = new Promise((resolve) => {
    release = resolve
  })
  await press('Try again')
  assert.equal(button.getAttribute('aria-disabled'), 'true')
  assert.equal(focused(), button)
  release()
  await pause()
  assert.ok(outOfDate())
  assert.equal(focused(), button)
  asked.length = 0
  await press('Try again')
  assert.ok(asked.includes('snapshot'))
  assert.equal(focused(), button)
})

test('once Try again works, the focus goes to Reserve time', async () => {
  await onTryAgain()
  failing = {}
  await press('Try again')
  assert.equal(outOfDate(), false)
  assert.ok(labelled('Reserve time')[0])
  assert.equal(focused(), labelled('Reserve time')[0])
})

test('the focus stays where the person put it when the notice goes away by itself', async () => {
  await onTryAgain()
  const other = dom.document.querySelector('[role="dialog"] button') as unknown as HTMLElement

  other.focus()
  assert.notEqual(focused(), labelled('Try again')[0])
  failing = {}
  await readAgain()
  assert.equal(outOfDate(), false)
  assert.ok(focused() === other)
})

for (const status of [401, 403, 404])
  test(`a refusal with ${String(status)} hides them, and a later failure does not bring them back`, async () => {
    await mount()
    assert.deepEqual(shows(), both)
    failing = all(status)
    await readAgain()
    assert.deepEqual(shows(), neither)
    failing = all(0)
    await readAgain()
    assert.deepEqual(shows(), neither)
  })

// One read is refused while the other gets no answer: the refusal wins.
for (const failed of [
  { capability: 503, snapshot: 403 },
  { capability: 404, snapshot: 0 },
])
  test(`tasks hide when the reads answer ${Object.values(failed).join(' and ')}`, async () => {
    await mount()
    failing = failed
    await readAgain()
    assert.deepEqual(shows(), { task: false, reminder: true })
    failing = { capability: 0, snapshot: 0 }
    await readAgain()
    assert.deepEqual(shows(), { task: false, reminder: true })
  })

test('the first read fails: nothing shows and nothing is said, and the next one fills it', async () => {
  failing = all(0)
  await mount()
  assert.deepEqual(shows(), neither)
  assert.deepEqual(errors, [])
  failing = {}
  await readAgain()
  assert.deepEqual(shows(), both)
})

test('another team or person never sees what the failed read kept', async () => {
  const open = await mount()

  failing = all(0)
  await open('team-b', 'ana')
  assert.equal(page().includes('Buy flowers'), false)
  await open('team-a', 'bruno')
  assert.deepEqual(shows(), neither)
})

test('narrow week keeps all dates selectable and moves the timed and all-day rows together', async () => {
  const proto = dom.HTMLElement.prototype
  const original = Object.getOwnPropertyDescriptor(proto, 'clientWidth')

  Object.defineProperty(proto, 'clientWidth', { configurable: true, get: () => 480 })
  try {
    await mount()
    const buttons = () => [...dom.document.querySelectorAll('.sticky button[aria-pressed]')]

    assert.equal(buttons().length, 7)
    assert.deepEqual(shows(), both)
    const other = buttons().find((button) => button.getAttribute('aria-pressed') === 'false')!
    const current = buttons().find((button) => button.getAttribute('aria-current') === 'date')!

    await act(async () => (other as unknown as HTMLElement).click())
    assert.equal(other.getAttribute('aria-pressed'), 'true')
    assert.deepEqual(shows(), neither)
    assert.equal(buttons().length, 7)
    await act(async () => (current as unknown as HTMLElement).click())
    assert.deepEqual(shows(), both)
  } finally {
    if (original) Object.defineProperty(proto, 'clientWidth', original)
    else Reflect.deleteProperty(proto, 'clientWidth')
  }
})

test('source shortcuts share filters with the calendar sidebar and remember the panel choice', async () => {
  const reopen = await mount()
  const sidebar = () => dom.document.querySelector('#automation-calendar-sidebar')
  const toggle = async (label: string) => {
    const control = dom.document.querySelector(`button[aria-label="${label}"]`)

    assert.ok(control, label)
    await act(async () => (control as unknown as HTMLButtonElement).click())
  }

  assert.equal(sidebar(), null)
  await toggle('My tasks')
  assert.equal(shows().task, false)
  await toggle('Show calendar sidebar')
  assert.ok(sidebar())
  assert.equal(shows().task, false)
  await reopen('team-b', 'ana')
  assert.ok(sidebar())
  await toggle('Hide calendar sidebar')
  await reopen('team-a', 'ana')
  assert.equal(sidebar(), null)
  assert.equal(shows().task, false)
  await toggle('My tasks')
  assert.deepEqual(shows(), both)
})
