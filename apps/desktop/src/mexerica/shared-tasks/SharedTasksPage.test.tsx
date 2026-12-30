import assert from 'node:assert/strict'

import {
  environmentManager,
  focusManager,
  notifyManager,
  onlineManager,
} from '@tanstack/react-query'
import { afterEach, jest, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { SharedTask, TaskOperation, TaskResult, TaskScope } from './contract'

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
notifyManager.setScheduler(queueMicrotask)

const task: SharedTask = {
  id: 'example',
  side: 'received',
  sender: 'A',
  assignee: 'B',
  title: 'Synthetic shared task',
  description: 'Synthetic detail',
  status: 'todo',
  revision: 1,
  updatedAt: '2026-12-16T12:00:00Z',
  unseen: true,
  history: [],
}
const ok = (value: unknown): TaskResult => ({ ok: true, value })
const calls: { scope: TaskScope; op: TaskOperation }[] = []
let handler: (scope: TaskScope, op: TaskOperation) => TaskResult | Promise<TaskResult>
let epochChange: (epoch: number) => void
let userId = 'b'

function basic(_scope: TaskScope, op: TaskOperation): TaskResult {
  if (op.kind === 'capability')
    return ok({ version: 1, read: true, write: false, teamName: 'Equipe fictícia' })
  if (op.kind === 'list') return ok({ items: [task] })

  return ok(task)
}

Object.assign(dom, {
  api: {
    mexericaSharedTaskEpoch: () => Promise.resolve(1),
    onMexericaSharedTaskScope: (change: typeof epochChange) => {
      epochChange = change

      return () => undefined
    },
    mexericaSharedTasks: (scope: TaskScope, op: TaskOperation) => {
      calls.push({ scope, op })

      return Promise.resolve(handler(scope, op))
    },
  },
})
mock.module('../../hooks/useCurrentUser', () => ({
  useCurrentUser: () => (userId ? { id: userId } : undefined),
}))
const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { SharedTasksPage } = await import('./SharedTasksPage')
const { POLL_MS, useSharedTaskCapability, useSharedTaskScope } = await import('./useSharedTasks')
const body = dom.document.body
const container = dom.document.createElement('div')

body.append(container)
let root: ReturnType<typeof createRoot>

handler = basic

function button(text: string) {
  const found = [...container.querySelectorAll('button')].find((el) =>
    el.textContent?.includes(text),
  )

  assert.ok(found, `Missing ${text}`)

  return found
}

const render = (teamId: string) => act(async () => root.render(<SharedTasksPage teamId={teamId} />))
const flush = () => act(async () => new Promise((done) => setTimeout(done, 0)))

async function mount(teamId: string) {
  root = createRoot(container as unknown as HTMLElement)
  await render(teamId)
  await flush()
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  calls.length = 0
  handler = basic
  userId = 'b'
})

test('no capability does not mount the list; read-only cannot mark seen or mutate', async () => {
  handler = (scope, op) =>
    scope.teamId === 'closed' ? { ok: false, status: 404 } : basic(scope, op)
  await mount('closed')
  assert.match(container.textContent ?? '', /unavailable/)
  assert.deepEqual(
    calls.map(({ op }) => op.kind),
    ['capability'],
  )
  await render('open')
  await flush()
  assert.match(container.textContent ?? '', /Assigned to me.*Assigned by me/)
  await act(() => button(task.title).click())
  assert.match(container.textContent ?? '', /Synthetic detail/)
  assert.doesNotMatch(container.textContent ?? '', /New shared task|Start task|Complete task/)
  assert.equal(
    calls.some(({ op }) => op.kind === 'seen' || op.kind === 'change'),
    false,
  )
})

test('a task removed from the refreshed list leaves no detail or residual notice', async () => {
  await mount('team-a')
  await act(() => button(task.title).click())
  assert.match(container.textContent ?? '', /Synthetic detail/)
  handler = (scope, op) => (op.kind === 'list' ? ok({ items: [] }) : basic(scope, op))
  await act(() => button('Refresh').click())
  await flush()
  assert.doesNotMatch(container.textContent ?? '', /Synthetic|This task is no longer available/)
  assert.match(container.textContent ?? '', /No shared tasks here/)
})

function CapabilityProbe({ teamId, pageOpen }: { teamId: string; pageOpen: boolean }) {
  const scope = useSharedTaskScope(teamId)
  const capability = useSharedTaskCapability(scope, pageOpen)

  return <span>{capability.data ? 'allowed' : 'closed'}</span>
}

test('the rail discovers on mount, team change, focus and reconnect but only an allowed open page polls', async () => {
  const isServer = environmentManager.isServer()

  environmentManager.setIsServer(() => false)
  jest.useFakeTimers()
  queryClient.mount()
  handler = (scope, op) =>
    scope.teamId === 'closed' ? { ok: false, status: 404 } : basic(scope, op)
  root = createRoot(container as unknown as HTMLElement)
  const show = (teamId: string, pageOpen: boolean) =>
    act(async () => root.render(<CapabilityProbe teamId={teamId} pageOpen={pageOpen} />))
  const advance = () =>
    act(async () => {
      jest.advanceTimersByTime(POLL_MS)
    })

  try {
    await show('closed', false)
    assert.equal(calls.length, 1)
    await advance()
    assert.equal(calls.length, 1)
    await show('open', false)
    assert.equal(calls.length, 2)
    await advance()
    assert.equal(calls.length, 2)
    await act(() => focusManager.setFocused(false))
    await act(() => focusManager.setFocused(true))
    assert.equal(calls.length, 3)
    await act(() => onlineManager.setOnline(false))
    await act(() => onlineManager.setOnline(true))
    assert.equal(calls.length, 4)
    await show('open', true)
    await advance()
    assert.equal(calls.length, 5)
    await show('closed', true)
    assert.equal(calls.length, 6)
    await advance()
    assert.equal(calls.length, 6)
  } finally {
    queryClient.unmount()
    focusManager.setFocused(undefined)
    onlineManager.setOnline(true)
    environmentManager.setIsServer(() => isServer)
    jest.useRealTimers()
  }
})

test('late task lists cannot repopulate after account, server epoch, team or offline changes', async () => {
  await mount('team-a')
  assert.match(container.textContent ?? '', /Synthetic shared task/)
  const delayed = Promise.withResolvers<TaskResult>()

  handler = (scope, op) => {
    if (scope.teamId !== 'team-a' || scope.epoch !== 1) {
      return op.kind === 'list' ? ok({ items: [] }) : basic(scope, op)
    }
    if (op.kind === 'list') return delayed.promise

    return basic(scope, op)
  }
  await act(() => button('Refresh').click())
  await act(() => dom.dispatchEvent(new dom.Event('offline')))
  assert.doesNotMatch(container.textContent ?? '', /Synthetic shared task/)
  assert.match(container.textContent ?? '', /Reconnect/)
  await act(() => delayed.resolve(ok({ items: [task] })))
  assert.doesNotMatch(container.textContent ?? '', /Synthetic shared task/)
  await act(() => dom.dispatchEvent(new dom.Event('online')))
  userId = 'new-account'
  await act(() => epochChange(2))
  await render('team-b')
  await flush()
  assert.doesNotMatch(container.textContent ?? '', /Synthetic shared task/)
  assert.match(container.textContent ?? '', /No shared tasks here/)
  assert.ok(
    calls.some(
      ({ scope }) =>
        scope.epoch === 2 && scope.teamId === 'team-b' && scope.userId === 'new-account',
    ),
  )
  userId = ''
  await render('team-b')
  assert.doesNotMatch(container.textContent ?? '', /Assigned to me/)
})

test('the assignee answers in Assigned to me and cannot complete the question as a task', async () => {
  let current: SharedTask = {
    ...task,
    unseen: false,
    title: 'What budget was released?',
    description: '',
    question: { field: { kind: 'number', unit: 'BRL' }, answer: null },
  }

  handler = (scope, op) => {
    if (op.kind === 'capability')
      return ok({ version: 1, read: true, write: true, teamName: 'Synthetic team' })
    if (op.kind === 'list') return ok({ items: [current] })
    if (op.kind === 'change' && op.body.action === 'answer') {
      current = {
        ...current,
        status: 'done',
        revision: 2,
        question: { ...current.question!, answer: op.body.answer! },
      }

      return ok({ task: current })
    }

    return basic(scope, op)
  }

  await mount('synthetic')
  await act(() => button(current.title).click())
  const send = button('Send answer')
  const number = container.querySelector('input[type="number"]')

  assert.ok(number)
  assert.equal(send.disabled, true)
  assert.doesNotMatch(container.textContent ?? '', /Complete task|Start task|Synthetic detail/)
  await act(() => {
    const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

    assert.ok(setter)
    setter.call(number, '42.50')
    number.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
  assert.equal(send.disabled, false)
  await act(() => {
    send.click()
    send.click()
  })
  await flush()
  assert.deepEqual(
    calls.flatMap(({ op }) =>
      op.kind === 'change'
        ? [{ action: op.body.action, answer: op.body.answer, revision: op.body.revision }]
        : [],
    ),
    [{ action: 'answer', answer: 42.5, revision: 1 }],
  )
  assert.match(container.textContent ?? '', /Answered: 42.5 BRL/)
})
