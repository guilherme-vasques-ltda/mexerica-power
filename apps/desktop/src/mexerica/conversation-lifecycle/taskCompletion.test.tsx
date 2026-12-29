import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { QueryClientProvider } from '@tanstack/react-query'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const name of Object.getOwnPropertyNames(dom))
  if (!(name in globalThis)) browser[name] = Reflect.get(dom, name)
for (const [name, value] of Object.entries(browser))
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
dom.localStorage.setItem('nuphos.locale', 'en')

const EMPTY = { settledAt: null, snoozedUntil: null, wokeReason: null }
const MERGED = '2026-12-19T15:10:00.000Z'
const AUTO = {
  ...EMPTY,
  settledAt: MERGED,
  automaticCompletion: { completedAt: MERGED, never: false },
}
const NEVER = { ...EMPTY, automaticCompletion: { completedAt: null, never: true } }

type Lifecycle = typeof EMPTY & {
  automaticCompletion?: { completedAt: string | null; never: boolean }
}

let preferenceAnswer: Promise<void> | undefined
let listingAnswer: Promise<void> | undefined
let preference: { supported: boolean; enabled?: boolean } = { supported: true, enabled: true }
let readFails = false
let detail: Lifecycle = EMPTY
let answer: (action: Record<string, unknown>) => Lifecycle = (_action) => EMPTY
const calls: unknown[] = []
const listed: Record<string, unknown>[] = []
let rows: { sessionId: string; lastActiveAt: string }[] = []

mock.module('../../api', () => ({
  api: {
    mexericaTaskCompletion: async (request: Record<string, unknown>) => {
      calls.push(request)
      if (request.type === 'read') await preferenceAnswer
      if (request.type === 'read' && readFails) throw new Error('offline')
      if (!preference.supported) return { supported: false }
      if (request.type === 'set')
        preference = { supported: true, enabled: Boolean(request.enabled) }
      if (request.type !== 'task') return preference

      return { ...preference, result: { lifecycle: answer(request.action as never) } }
    },
    agentGetConversationLifecycle: async (_s: string, _t?: string, completion?: boolean) => {
      calls.push({ type: 'get', completion })

      return { lifecycle: detail, activeAutomations: { loops: 0, triggers: 0 } }
    },
    agentSetConversationLifecycle: async () => ({ lifecycle: EMPTY }),
    agentListConversations: async (_team: string, options: Record<string, unknown>) => {
      listed.push(options)
      if (options.taskCompletion) await listingAnswer

      return { conversations: rows, nextCursor: null, hasMore: false }
    },
  },
  parseAtlasError: (error: unknown) => ({ code: undefined, message: String(error) }),
  decideErrorToast: () => ({ action: 'hide' }),
}))

const { toast } = await import('../../components/ui/toast')
const toasts: string[] = []

toast.info = ((title: string) => void toasts.push(`info:${title}`)) as never
toast.apiError = ((title: string) => void toasts.push(`error:${title}`)) as never
const { queryClient } = await import('../../lib/query/client')
const { setConversationLifecycleEnabled } = await import('./preference')
const { TaskLifecycleButtons } = await import('./TaskLifecycleActions')
const { useConversationLifecycleActions } = await import('./queries')
const { useTaskCompletionAction } = await import('./taskCompletion')
const { queryKeys } = await import('../../lib/query/keys')
const { lifecycleMenuItems } = await import('./sidebarLifecycleItems')
const { useSidebarLifecycleListing } = await import('./useSidebarLifecycleListing')
const { TaskCompletionPreference } = await import('../settings/TaskCompletionPreference')
const { createRoot } = await import('react-dom/client')

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

async function render(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(element))
  await settle()

  return {
    container,
    close: async () => {
      await act(() => root.unmount())
      dom.document.body.innerHTML = ''
    },
  }
}

const task = (lifecycle: Lifecycle = EMPTY) =>
  render(createElement(TaskLifecycleButtons, { teamId: 'team', sessionId: 's1', lifecycle }))
const button = (root: ParentNode, label: string) =>
  [...root.querySelectorAll('button')].find((item) => item.textContent?.trim() === label)
const click = async (root: ParentNode, label: string) => {
  await act(() => button(root, label)!.click())
  await settle()
}
const lastTask = () => calls.filter((call) => (call as { type: string }).type === 'task').at(-1)

beforeEach(() => {
  calls.length = 0
  listed.length = 0
  toasts.length = 0
  preference = { supported: true, enabled: true }
  readFails = false
  preferenceAnswer = undefined
  listingAnswer = undefined
  rows = []
  detail = EMPTY
  answer = () => EMPTY
  queryClient.clear()
  setConversationLifecycleEnabled(true)
})

test('an older server keeps the old buttons and never asks for automatic completion', async () => {
  preference = { supported: false }
  const view = await task({ ...EMPTY, settledAt: MERGED })

  try {
    assert.ok(button(view.container, 'Mark active'))
    assert.equal(view.container.querySelector('[data-task-completion]'), null)
    assert.ok(!calls.some((call) => (call as { type: string }).type === 'get'))
  } finally {
    await view.close()
  }
})

test('Undo sends the merge it saw, the Task returns to Active and it is announced', async () => {
  detail = AUTO
  const view = await task()

  try {
    assert.ok(calls.some((call) => JSON.stringify(call) === '{"type":"get","completion":true}'))
    assert.match(view.container.textContent ?? '', /Completed on its own/)
    await click(view.container, 'Undo completion')
    assert.deepEqual(lastTask(), {
      type: 'task',
      teamId: 'team',
      sessionId: 's1',
      action: { automaticCompletion: 'undo', completedAt: MERGED },
    })
    assert.ok(button(view.container, 'Done for now'))
    assert.equal(dom.document.querySelector('[role="status"]')?.textContent, 'Job back in Active')
  } finally {
    await view.close()
  }
})

test('Undo racing a newer merge keeps the Task done and says why', async () => {
  detail = AUTO
  const newer = '2026-12-20T09:00:00.000Z'

  answer = () => ({
    ...AUTO,
    settledAt: newer,
    automaticCompletion: { completedAt: newer, never: false },
  })
  const view = await task()

  try {
    await click(view.container, 'Undo completion')
    assert.deepEqual(toasts, ['info:Another merged pull request completed this Job again.'])
    assert.ok(button(view.container, 'Undo completion'))
  } finally {
    await view.close()
  }
})

test('a failed change is shown and the Task stays as it was', async () => {
  detail = AUTO
  answer = () => {
    throw new Error('server down')
  }
  const view = await task()

  try {
    await click(view.container, 'Undo completion')
    assert.deepEqual(toasts, ['error:Could not change the Job'])
    assert.ok(button(view.container, 'Undo completion'))
  } finally {
    await view.close()
  }
})

test('a cached lifecycle probe, which holds a page, does not break a lifecycle change', async () => {
  const probeKey = [...queryKeys.agentSessions('team'), 'lifecycle-probe']
  const page = { conversations: [], nextCursor: null }
  const actions: {
    change: ReturnType<typeof useConversationLifecycleActions>['setState']
    complete: ReturnType<typeof useTaskCompletionAction>['run']
  }[] = []

  function Actions() {
    const { setState: change } = useConversationLifecycleActions('team')
    const { run: complete } = useTaskCompletionAction('team')

    actions.push({ change, complete })

    return null
  }

  queryClient.setQueryData(probeKey, page)
  const view = await render(createElement(Actions))

  try {
    await act(async () => {
      const { change, complete } = actions.at(-1)!

      assert.deepEqual(await change('s1', { state: 'active' } as never), EMPTY)
      assert.deepEqual(await complete('s1', { automaticCompletion: 'allow' } as never), EMPTY)
    })
    assert.deepEqual(toasts, [])
    assert.deepEqual(queryClient.getQueryData(probeKey), page)
  } finally {
    await view.close()
  }
})

test('Never and Allow per Task; with the setting off, only Undo and Allow remain', async () => {
  answer = () => NEVER
  const plain = await task()

  try {
    await click(plain.container, 'Never auto-complete')
    assert.deepEqual((lastTask() as { action: unknown }).action, { automaticCompletion: 'never' })
    assert.match(plain.container.textContent ?? '', /never completed on its own/)
    answer = () => EMPTY
    await click(plain.container, 'Allow auto-complete')
    assert.deepEqual((lastTask() as { action: unknown }).action, { automaticCompletion: 'allow' })
  } finally {
    await plain.close()
  }
  preference = { supported: true, enabled: false }
  queryClient.clear()
  const off = await task()

  try {
    assert.equal(button(off.container, 'Never auto-complete'), undefined)
  } finally {
    await off.close()
  }
})

test('the sidebar menu offers Undo only for a Task listed with automatic completion', () => {
  const keys = (lifecycle: Lifecycle, taskCompletion?: { enabled: boolean }) =>
    lifecycleMenuItems({ lifecycle, sessionId: 's1', taskCompletion }).map(({ key }) => key)

  assert.deepEqual(keys(AUTO), ['mark-active', 'snooze'])
  assert.deepEqual(keys(AUTO, { enabled: false }), [
    'undo-completion',
    'snooze',
    'never-completion',
  ])
  assert.deepEqual(keys(EMPTY, { enabled: false }), ['done-for-now', 'snooze'])
})

const shown: (string[] | undefined)[] = []

function Hook() {
  shown.push(useSidebarLifecycleListing('team').listing.data?.map(({ sessionId }) => sessionId))

  return null
}

const Listing = () =>
  createElement(QueryClientProvider, { client: queryClient }, createElement(Hook))

test('the sidebar asks for automatic completion only when the server announced it', async () => {
  rows = [{ sessionId: 's1', lastActiveAt: MERGED }]
  const on = await render(createElement(Listing))

  await on.close()
  assert.ok(listed.some((options) => options.taskCompletion === true))
  queryClient.clear()
  listed.length = 0
  preference = { supported: false }
  const old = await render(createElement(Listing))

  await old.close()
  assert.ok(listed.length > 0)
  assert.ok(listed.every((options) => !('taskCompletion' in options)))
})

test('the rows never blank when the server announces automatic completion after they load', async () => {
  const announced = Promise.withResolvers<void>()
  const relisted = Promise.withResolvers<void>()

  preferenceAnswer = announced.promise
  listingAnswer = relisted.promise
  rows = [{ sessionId: 's1', lastActiveAt: MERGED }]
  shown.length = 0
  const view = await render(createElement(Listing))

  try {
    assert.deepEqual(shown.at(-1), ['s1'])
    shown.length = 0
    announced.resolve()
    await settle()
    assert.ok(listed.some((options) => options.taskCompletion === true))
    assert.ok(shown.length > 0)
    assert.ok(shown.every((ids) => ids?.join() === 's1'))
    // The answer that was asked for with automatic completion replaces them.
    rows = [{ sessionId: 's2', lastActiveAt: MERGED }]
    relisted.resolve()
    await settle()
    assert.deepEqual(shown.at(-1), ['s2'])
  } finally {
    await view.close()
  }
})

test('the setting saves for the account, and an older server or a failed read say why', async () => {
  const view = await render(createElement(TaskCompletionPreference))
  const toggle = () => view.container.querySelector('[role="switch"]') as HTMLButtonElement

  try {
    assert.equal(toggle().getAttribute('aria-checked'), 'true')
    await act(() => toggle().click())
    await settle()
    assert.deepEqual(calls.at(-1), { type: 'set', enabled: false })
    assert.equal(toggle().getAttribute('aria-checked'), 'false')
  } finally {
    await view.close()
  }
  preference = { supported: false }
  queryClient.clear()
  const old = await render(createElement(TaskCompletionPreference))

  try {
    assert.equal(
      (old.container.querySelector('[role="switch"]') as HTMLButtonElement).disabled,
      true,
    )
    assert.match(old.container.textContent ?? '', /Your server does not offer this yet/)
  } finally {
    await old.close()
  }
  readFails = true
  queryClient.clear()
  const failed = await render(createElement(TaskCompletionPreference))

  try {
    assert.match(failed.container.textContent ?? '', /Could not load this setting/)
    preference = { supported: true, enabled: true }
    readFails = false
    await click(failed.container, 'Try again')
    assert.equal(
      failed.container.querySelector('[role="switch"]')?.getAttribute('aria-checked'),
      'true',
    )
  } finally {
    await failed.close()
  }
})
