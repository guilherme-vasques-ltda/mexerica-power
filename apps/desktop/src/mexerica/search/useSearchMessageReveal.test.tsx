// Original code for Mexerica.
import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, StrictMode, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

import type { Tab } from '../../components/agent/panel/model'

const TOTAL = 10000
const TAIL = 30
const ANSWER_MS = 200

const stored = (index: number) => ({
  id: `m${index}`,
  role: index % 2 ? 'assistant' : 'user',
  parts: [{ type: 'text', text: `message ${index}` }],
  createdAt: '2026-01-01T00:00:00.000Z',
})

let reads: { before: number; limit: number }[] = []
let gone = new Set<number>()
let offline = false
/** Loaded, and the conversation shows nothing for it. */
let hidden = ''
let toasts: string[] = []

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  document: dom.document,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  location: dom.location,
  CSS: { escape: (text: string) => text },
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: (run: () => void) => setTimeout(run, 16),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const real = await import('../../api')

mock.module('../../api', () => ({
  ...real,
  api: {
    agentGetConversationMessages: async (_id: string, page: { before: number; limit: number }) => {
      reads.push(page)
      await new Promise((resolve) => setTimeout(resolve, ANSWER_MS))
      if (offline) throw new Error('fetch failed')
      const kept: number[] = []

      for (let i = page.before - 1; i >= 0 && kept.length < page.limit; i -= 1)
        if (!gone.has(i)) kept.unshift(i)

      return { messages: kept.map(stored), firstIndex: kept[0] ?? 0 }
    },
  },
}))
const say = (title: string) => {
  toasts.push(title)
}

mock.module('../../components/ui/toast', () => ({
  toast: { error: say, info: say, apiError: say },
}))

const text = ({ message }: { message: { id: string } }) => <span>{message.id}</span>

mock.module('../../components/agent/panel/UserMessage', () => ({ UserMessage: text }))
mock.module('../../components/agent/panel/AssistantMessage', () => ({ AssistantMessage: text }))
const { HistoryExcerpt } = await import('./HistoryExcerpt')
const { runLoadEarlierMessages } = await import('../../components/agent/panel/loadEarlierMessages')
const { clearPendingMessageReveal } = await import('./messageNavigation')
const { dispatchMessageSearchReveal, useSearchMessageReveal } =
  await import('./useSearchMessageReveal')

const tabOf = (sessionId: string) =>
  ({
    id: `tab-${sessionId}`,
    sessionId,
    messages: Array.from({ length: TAIL }, (_, i) => stored(TOTAL - TAIL + i)),
    historyBaseIndex: TOTAL - TAIL,
  }) as unknown as Tab

let show: (sessionId: string) => void
let close: () => Promise<void>

/** The panel, on one of two conversations. */
function Panel() {
  const [tabs, setTabs] = useState([tabOf('s'), tabOf('other')])
  const [active, setActive] = useState('s')
  const tabsRef = useRef(tabs)
  const panelRootRef = useRef<HTMLElement | null>(null)
  const activeTab = tabs.find((tab) => tab.sessionId === active)!

  useLayoutEffect(() => {
    tabsRef.current = tabs
    show = setActive
  })
  const loadEarlierMessages = useCallback(
    (tabId: string, limit?: number) =>
      runLoadEarlierMessages({ setTabs, tabsRef, teamId: 'team' }, tabId, limit),
    [],
  )

  const history = useSearchMessageReveal({
    teamId: 'team',
    activeTab,
    tabsRef,
    panelRootRef,
    loadEarlierMessages,
  })

  return (
    <div ref={panelRootRef}>
      {history?.sessionId === activeTab.sessionId && (
        <HistoryExcerpt history={history} tab={activeTab} teamId="team" onOpen={() => {}} />
      )}
      {activeTab.messages
        .filter(({ id }) => id !== hidden)
        .map(({ id }) => (
          <p key={id} data-message-id={id} />
        ))}
    </div>
  )
}

let box = dom.document.createElement('div')

const wait = async (ms: number) => {
  for (let i = 0; i < ms; i += 50)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
}
const find = (index: number) =>
  act(async () =>
    dispatchMessageSearchReveal({
      sessionId: 's',
      messageId: `m${index}`,
      messageIndex: index,
      conversationKind: 'agent',
    }),
  )
const marked = (index: number) =>
  box.querySelector(`[data-message-id="m${index}"]`)?.classList.contains('ring-2') ?? false

/** A panel on its newest messages, as Strict Mode mounts it in development. */
async function open() {
  box = dom.document.createElement('div')
  dom.document.body.appendChild(box)
  const root = createRoot(box as unknown as HTMLElement)

  reads = []
  gone = new Set()
  offline = false
  hidden = ''
  toasts = []
  await act(async () =>
    root.render(
      <StrictMode>
        <Panel />
      </StrictMode>,
    ),
  )
  close = () => act(async () => root.unmount())
}

/** Milliseconds until the message is on screen and marked, or undefined after a minute. */
async function reach(index: number) {
  const from = Date.now()

  await find(index)
  while (Date.now() - from < 60_000) {
    if (marked(index)) return Date.now() - from
    if (toasts.length) return undefined
    await wait(50)
  }
}

test.each([50, 100, 180, 200, 400, 999])('a message %i back is reached', async (back) => {
  await open()
  const ms = await reach(TOTAL - back)

  await wait(5000)
  const messages = box.querySelectorAll('[data-message-id]').length

  expect(ms).toBeDefined()
  expect(messages).toBe(back <= TAIL + 100 ? back + 20 : TAIL + 41)
  expect(reads).toHaveLength(1)
  expect(Math.max(...reads.map(({ limit }) => limit))).toBeLessThanOrEqual(100)
  expect(toasts).toEqual([])
  await close()
  clearPendingMessageReveal()
})

test('messages deleted in between do not stop it', async () => {
  await open()
  gone = new Set(Array.from({ length: 200 }, (_, i) => 700 + i))
  expect(await reach(600)).toBeDefined()
  await close()
  clearPendingMessageReveal()
})

test('a message that is gone is said to be gone, once', async () => {
  await open()
  gone = new Set([600])
  await find(600)
  await wait(20_000)
  expect(toasts).toEqual(["We couldn't find that message anymore, so we opened the conversation."])
  await close()
  clearPendingMessageReveal()
})

test('a message newer than what is loaded is not said to be gone', async () => {
  await open()
  await find(TOTAL + 3)
  await wait(20_000)
  expect(reads).toEqual([])
  expect(toasts).toEqual([])
  await close()
  clearPendingMessageReveal()
})

test('a message that shows nothing is not said to be gone', async () => {
  await open()
  hidden = 'm9990'
  await find(9990)
  await wait(20_000)
  expect(reads).toEqual([])
  expect(toasts).toEqual([])
  await close()
  clearPendingMessageReveal()
})

test('no answer is not taken for a message that is gone', async () => {
  await open()
  offline = true
  await find(600)
  await wait(20_000)
  expect(toasts).toEqual(["Couldn't load older messages"])
  expect(reads).toHaveLength(2)
  await close()
  clearPendingMessageReveal()
})

test('another conversation on screen stops the reads; coming back goes on', async () => {
  await open()
  await find(100)
  await wait(50)
  await act(async () => show('other'))
  await wait(1000)
  expect(box.querySelectorAll('[data-message-id="m100"]')).toHaveLength(0)
  const left = reads.length

  await wait(10_000)
  expect(reads).toHaveLength(left)
  expect(toasts).toEqual([])
  await act(async () => show('s'))
  await wait(10_000)
  expect(box.querySelector('[data-message-id="m100"]')).not.toBeNull()
  await close()
  clearPendingMessageReveal()
})

test('opens a distant hit and expands both ways without pulling intervening pages into the live tail', async () => {
  await open()
  expect(await reach(100)).toBeDefined()
  expect(reads).toEqual([{ before: 121, limit: 41 }])
  expect(box.querySelectorAll('p')).toHaveLength(TAIL)
  for (const name of ['Load earlier messages', 'Load more']) {
    const button = Array.from(box.querySelectorAll('button')).find((el) => el.textContent === name)

    expect(button).toBeDefined()
    await act(async () => button!.click())
    await wait(500)
  }
  expect(reads).toEqual([
    { before: 121, limit: 41 },
    { before: 80, limit: 30 },
    { before: 151, limit: 30 },
  ])
  expect(box.querySelectorAll('p')).toHaveLength(TAIL)
  expect(box.querySelector('[data-message-id="m50"]')).not.toBeNull()
  expect(box.querySelector('[data-message-id="m150"]')).not.toBeNull()
  expect(box.querySelector('[data-message-id="m9970"]')).not.toBeNull()
  expect(await reach(9996)).toBeDefined()
  expect(box.querySelectorAll('[data-message-id="m100"]')).toHaveLength(0)
  expect(reads).toHaveLength(3)
  await close()
  clearPendingMessageReveal()
})

test('a new jump replaces an in-flight window', async () => {
  await open()
  await find(100)
  await wait(50)
  await find(700)
  await wait(1000)
  expect(marked(700)).toBe(true)
  expect(box.querySelectorAll('[data-message-id="m100"]')).toHaveLength(0)
  expect(toasts).toEqual([])
  await close()
  clearPendingMessageReveal()
})
