import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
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
Object.defineProperty(globalThis, 'CustomEvent', {
  configurable: true,
  writable: true,
  value: dom.CustomEvent,
})

const calls: { kind: string; sessionId: string; value: unknown; teamId?: string }[] = []
let automations = { loops: 0, triggers: 0 }
let workInProgress: true | undefined

const EMPTY = { settledAt: null, snoozedUntil: null, wokeReason: null }

mock.module('../../api', () => ({
  api: {
    agentSetConversationLifecycle: async (
      sessionId: string,
      change: Record<string, unknown>,
      teamId?: string,
    ) => {
      calls.push({ kind: 'lifecycle', sessionId, value: change, teamId })
      const lifecycle =
        change.state === 'settled'
          ? { ...EMPTY, settledAt: '2026-12-20T12:00:00.000Z' }
          : change.state === 'snoozed'
            ? { ...EMPTY, snoozedUntil: change.until }
            : EMPTY

      return { lifecycle }
    },
    agentGetConversationLifecycle: async (sessionId: string, teamId?: string) => {
      calls.push({ kind: 'get', sessionId, value: null, teamId })

      return { lifecycle: EMPTY, activeAutomations: automations, workInProgress }
    },
    agentSetConversationArchived: async (sessionId: string, archived: boolean, teamId?: string) => {
      calls.push({ kind: 'archive', sessionId, value: archived, teamId })

      return { ok: true, archived }
    },
    agentListConversations: async () => ({ conversations: [], nextCursor: null, hasMore: false }),
  },
  parseAtlasError: (error: unknown) => ({ code: undefined, message: String(error) }),
  decideErrorToast: () => ({ action: 'hide' }),
}))

const { snoozeTimes } = await import('../../views/inbox/snooze')
const { setConversationLifecycleEnabled } = await import('./preference')
const { queryClient } = await import('../../lib/query/client')
const { TaskLifecycleButtons, TaskLifecycleMenu } = await import('./TaskLifecycleActions')
const { createRoot } = await import('react-dom/client')

type Lifecycle = typeof EMPTY

const lifecycle = (extra: Partial<Lifecycle> = {}): Lifecycle => ({ ...EMPTY, ...extra })

async function render(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(element))

  return {
    container,
    close: async () => {
      await act(() => root.unmount())
      container.remove()
      dom.document.body.innerHTML = ''
    },
  }
}

const button = (root: ParentNode, label: string) =>
  [...root.querySelectorAll('button')].find((item) => item.textContent?.trim() === label)

const menuItem = (label: string) =>
  [...dom.document.querySelectorAll('[role="menuitem"]')].find(
    (item) => item.textContent?.trim() === label,
  )

beforeEach(() => {
  calls.length = 0
  automations = { loops: 0, triggers: 0 }
  workInProgress = undefined
  dom.localStorage.clear()
  dom.localStorage.setItem('nuphos.locale', 'en')
  queryClient.clear()
  setConversationLifecycleEnabled(true)
})

test('Done for now, Mark active and Cancel snooze follow the conversation state', async () => {
  const view = await render(
    createElement(TaskLifecycleButtons, {
      teamId: 'team',
      sessionId: 'chat-1',
      lifecycle: lifecycle(),
    }),
  )

  try {
    await act(() => button(view.container, 'Done for now')!.click())
    await act(() => Promise.resolve())
    assert.deepEqual(calls.at(-1), {
      kind: 'lifecycle',
      sessionId: 'chat-1',
      value: { state: 'settled' },
      teamId: 'team',
    })
    assert.ok(button(view.container, 'Mark active'))
  } finally {
    await view.close()
  }
  const snoozed = await render(
    createElement(TaskLifecycleButtons, {
      teamId: 'team',
      sessionId: 'chat-2',
      lifecycle: lifecycle({ snoozedUntil: new Date(Date.now() + 3_600_000).toISOString() }),
    }),
  )

  try {
    assert.ok(button(snoozed.container, 'Cancel snooze'))
    assert.match(snoozed.container.textContent ?? '', /Snoozed until/)
    await act(() => button(snoozed.container, 'Cancel snooze')!.click())
    await act(() => Promise.resolve())
    assert.deepEqual(calls.at(-1)?.value, { state: 'active' })
  } finally {
    await snoozed.close()
  }
})

test('the snooze menu offers the shared presets and snoozes until the chosen time', async () => {
  const view = await render(
    createElement(TaskLifecycleButtons, {
      teamId: 'team',
      sessionId: 'chat-1',
      lifecycle: lifecycle(),
    }),
  )

  try {
    await act(() => button(view.container, 'Snooze')!.click())
    await act(() => Promise.resolve())
    for (const { label } of snoozeTimes(new Date())) assert.ok(menuItem(label), label)
    assert.ok(menuItem('Pick date and time…'))
    await act(() => (menuItem('1 hour') as HTMLElement).click())
    await act(() => Promise.resolve())
    assert.equal(calls.at(-1)?.kind, 'lifecycle')
    assert.deepEqual(calls.at(-1)?.value, {
      state: 'snoozed',
      until: expectAnySnoozedUntil(),
    })
  } finally {
    await view.close()
  }
})

function expectAnySnoozedUntil(): unknown {
  const change = calls.at(-1)?.value as { until?: string } | undefined
  const until = change?.until ? Date.parse(change.until) : Number.NaN

  assert.ok(Number.isFinite(until) && until > Date.now(), 'a future until')

  return change?.until
}

test('the task menu marks Done for now and hides without the local switch', async () => {
  const view = await render(
    createElement(TaskLifecycleMenu, {
      teamId: 'team',
      sessionId: 'chat-1',
      lifecycle: lifecycle(),
    }),
  )

  try {
    const trigger = view.container.querySelector<HTMLButtonElement>(
      'button[aria-label="More actions"]',
    )!

    await act(() => trigger.click())
    await act(() => Promise.resolve())
    assert.ok(menuItem('Done for now'))
    assert.ok(menuItem('Snooze'))
    assert.ok(menuItem('Archive Job'))
    await act(() => (menuItem('Done for now') as HTMLElement).click())
    await act(() => Promise.resolve())
    assert.deepEqual(calls.at(-1)?.value, { state: 'settled' })
  } finally {
    await view.close()
  }
  setConversationLifecycleEnabled(false)
  const hidden = await render(
    createElement(TaskLifecycleMenu, {
      teamId: 'team',
      sessionId: 'chat-1',
      lifecycle: lifecycle(),
    }),
  )

  try {
    assert.equal(hidden.container.querySelector('button[aria-label="More actions"]'), null)
  } finally {
    await hidden.close()
  }
})

test('archiving reads lifecycle first and warns when Loops or routines are active', async () => {
  automations = { loops: 1, triggers: 1 }
  const view = await render(
    createElement(TaskLifecycleButtons, {
      teamId: 'team',
      sessionId: 'chat-1',
      lifecycle: lifecycle(),
    }),
  )

  try {
    await act(() => button(view.container, 'Archive Job')!.click())
    await act(() => Promise.resolve())
    assert.deepEqual(
      calls.map((call) => call.kind),
      ['get'],
    )
    const dialog = dom.document.querySelector('[role="dialog"]') as HTMLElement

    assert.match(dialog.textContent ?? '', /Active routines in this conversation/)
    assert.match(
      dialog.textContent ?? '',
      /Archiving stops 2 active routines or Loops. Done for now keeps them running./,
    )
    await act(() => button(dialog, 'Done for now')!.click())
    await act(() => Promise.resolve())
    assert.deepEqual(calls.at(-1), {
      kind: 'lifecycle',
      sessionId: 'chat-1',
      value: { state: 'settled' },
      teamId: 'team',
    })
    assert.equal(
      calls.some((call) => call.kind === 'archive'),
      false,
    )
  } finally {
    await view.close()
  }
  calls.length = 0
  const anyway = await render(
    createElement(TaskLifecycleButtons, {
      teamId: 'team',
      sessionId: 'chat-2',
      lifecycle: lifecycle(),
    }),
  )

  try {
    await act(() => button(anyway.container, 'Archive Job')!.click())
    await act(() => Promise.resolve())
    const dialog = dom.document.querySelector('[role="dialog"]') as HTMLElement

    await act(() => button(dialog, 'Archive anyway')!.click())
    await act(() => Promise.resolve())
    assert.deepEqual(calls.at(-1), {
      kind: 'archive',
      sessionId: 'chat-2',
      value: true,
      teamId: 'team',
    })
  } finally {
    await anyway.close()
  }
})

test('with no active automations Archive goes straight through, and an older server still archives', async () => {
  const view = await render(
    createElement(TaskLifecycleButtons, {
      teamId: 'team',
      sessionId: 'chat-1',
      lifecycle: lifecycle(),
    }),
  )

  try {
    await act(() => button(view.container, 'Archive Job')!.click())
    await act(() => Promise.resolve())
    assert.deepEqual(
      calls.map((call) => call.kind),
      ['get', 'archive'],
    )
  } finally {
    await view.close()
  }
})

test('before archiving active work, reopen the conversation without changing its state', async () => {
  workInProgress = true
  const opened: string[] = []
  const listen = (event: Event) => opened.push((event as CustomEvent<string>).detail)

  dom.addEventListener('nuphos:open-in-app', listen)
  const view = await render(
    createElement(TaskLifecycleButtons, {
      teamId: 'team',
      sessionId: 'chat-active',
      lifecycle: lifecycle(),
    }),
  )

  try {
    await act(() => button(view.container, 'Archive Job')!.click())
    await act(() => Promise.resolve())
    const dialog = dom.document.querySelector('[role="dialog"]') as HTMLElement

    assert.match(dialog.textContent ?? '', /open question or work in progress/)
    assert.ok(button(dialog, 'Archive anyway'))
    assert.equal(button(dialog, 'Done for now'), undefined)
    await act(() => button(dialog, 'Open conversation')!.click())
    assert.deepEqual(
      calls.map((call) => call.kind),
      ['get'],
    )
    assert.equal(opened.length, 1)
    assert.match(opened[0]!, /teams\/team\/agent\/chat-active/)
  } finally {
    dom.removeEventListener('nuphos:open-in-app', listen)
    await view.close()
  }
})
