import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AreaTask } from './model'
import type { ConversationLifecycle } from '../conversation-lifecycle/contract'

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

const calls: unknown[][] = []
let automations = { loops: 0, triggers: 0 }
const EMPTY: ConversationLifecycle = { settledAt: null, snoozedUntil: null, wokeReason: null }

mock.module('./parts', () => ({
  StateWord: (props: { state: string }) => createElement('span', null, props.state),
  WhoCell: () => null,
}))
mock.module('../../api', () => ({
  api: {
    agentSetConversationLifecycle: async (
      sessionId: string,
      change: Record<string, unknown>,
      teamId?: string,
    ) => {
      calls.push(['lifecycle', sessionId, change, teamId])
      const lifecycle =
        change.state === 'settled'
          ? { ...EMPTY, settledAt: '2026-12-20T12:00:00.000Z' }
          : change.state === 'snoozed'
            ? { ...EMPTY, snoozedUntil: change.until }
            : EMPTY

      return { lifecycle }
    },
    agentGetConversationLifecycle: async (sessionId: string, teamId?: string) => {
      calls.push(['get', sessionId, teamId])

      return { lifecycle: EMPTY, activeAutomations: automations }
    },
    agentSetConversationArchived: async (sessionId: string, archived: boolean, teamId?: string) => {
      calls.push(['archive', sessionId, archived, teamId])

      return { ok: true, archived }
    },
    agentListConversations: async () => ({ conversations: [], nextCursor: null, hasMore: false }),
  },
  parseAtlasError: (error: unknown) => ({ code: undefined, message: String(error) }),
  decideErrorToast: () => ({ action: 'hide' }),
}))

const { setConversationLifecycleEnabled } = await import('../conversation-lifecycle/preference')
const { queryClient } = await import('../../lib/query/client')
const { NativeTaskDialog } = await import('./NativeTaskDialog')
const { createRoot } = await import('react-dom/client')

const task = (lifecycle?: ConversationLifecycle): AreaTask => ({
  ref: 'task:chat-1',
  title: 'Ship it',
  state: 'done',
  who: 'Codex',
  lastActivityAt: null,
  source: 'native',
  own: true,
  sessionId: 'chat-1',
  canArchive: true,
  ...(lifecycle ? { lifecycle } : {}),
})

async function render(current: AreaTask) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(NativeTaskDialog, {
        teamId: 'team',
        task: current,
        onOpenConversation: () => {},
        onClose: () => {},
      }),
    ),
  )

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
const warningDialog = () =>
  [...dom.document.querySelectorAll<HTMLElement>('[role="dialog"]')].find((dialog) =>
    dialog.textContent?.includes('Active routines in this conversation'),
  )

beforeEach(() => {
  calls.length = 0
  automations = { loops: 0, triggers: 0 }
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  dom.localStorage.setItem('nuphos.locale', 'en')
  queryClient.clear()
  setConversationLifecycleEnabled(true)
})

test('the task dialog marks Done for now, updates its action and shows the wake badge', async () => {
  const view = await render(task({ ...EMPTY, wokeReason: 'question' }))

  try {
    assert.ok(dom.document.body.querySelector('[aria-label="Asked you something"]'))
    assert.ok(button(dom.document, 'Done for now'))
    await act(() => button(dom.document, 'Done for now')!.click())
    await act(() => Promise.resolve())
    assert.deepEqual(calls.at(-1), ['lifecycle', 'chat-1', { state: 'settled' }, 'team'])
    assert.ok(button(dom.document, 'Mark active'))
    assert.equal(button(dom.document, 'Done for now'), undefined)
  } finally {
    await view.close()
  }
})

test('the switch off and an older server hide the lifecycle actions', async () => {
  setConversationLifecycleEnabled(false)
  const off = await render(task({ ...EMPTY }))

  try {
    assert.equal(dom.document.querySelector('[data-lifecycle-actions]'), null)
    assert.equal(button(dom.document, 'Done for now'), undefined)
  } finally {
    await off.close()
  }
  const old = await render(task())

  try {
    assert.equal(dom.document.querySelector('[data-lifecycle-actions]'), null)
    assert.equal(button(dom.document, 'Done for now'), undefined)
  } finally {
    await old.close()
  }
})

test('archiving warns about active routines and offers Done for now', async () => {
  automations = { loops: 0, triggers: 1 }
  const view = await render(task({ ...EMPTY }))

  try {
    await act(() => button(dom.document, 'Archive Task')!.click())
    await act(() => Promise.resolve())
    const dialog = warningDialog()!

    assert.match(
      dialog.textContent ?? '',
      /Archiving stops 1 active routine or Loop\. Done for now keeps it running\./,
    )
    await act(() => button(dialog, 'Done for now')!.click())
    await act(() => Promise.resolve())
    assert.deepEqual(calls.at(-1), ['lifecycle', 'chat-1', { state: 'settled' }, 'team'])
    assert.equal(
      calls.some((call) => call[0] === 'archive'),
      false,
    )
  } finally {
    await view.close()
  }
})

test('Archive anyway archives and with nothing active Archive goes straight through', async () => {
  automations = { loops: 1, triggers: 0 }
  const view = await render(task({ ...EMPTY }))

  try {
    await act(() => button(dom.document, 'Archive Task')!.click())
    await act(() => Promise.resolve())
    const dialog = warningDialog()!

    await act(() => button(dialog, 'Archive anyway')!.click())
    await act(() => Promise.resolve())
    assert.deepEqual(calls.at(-1), ['archive', 'chat-1', true, 'team'])
  } finally {
    await view.close()
  }
  calls.length = 0
  automations = { loops: 0, triggers: 0 }
  const plain = await render(task({ ...EMPTY }))

  try {
    await act(() => button(dom.document, 'Archive Task')!.click())
    await act(() => Promise.resolve())
    assert.deepEqual(
      calls.map((call) => call[0]),
      ['get', 'archive'],
    )
  } finally {
    await plain.close()
  }
})
