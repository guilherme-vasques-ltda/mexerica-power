import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, createRef } from 'react'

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

const toasts: string[] = []
let enabled = true
let found: { conversation: object }[] = []
let loading = false

mock.module('../../lib/searchAnalytics', () => ({ trackSearch: () => {} }))
mock.module('../berga/queries', () => ({ useBergaEnabled: () => enabled }))
mock.module('../../components/ui/toast', () => ({
  toast: { apiError: (title: string) => toasts.push(title) },
}))
mock.module('../../components/session-search/useSearchResults', () => ({
  useSearchResults: () => ({
    sessions: found,
    people: [],
    loading,
    error: false,
    recent: false,
    hasMore: false,
    loadingMore: false,
    loadMore: () => Promise.resolve(),
    retry: () => {},
  }),
}))
mock.module('../../views/inbox/useInboxQuestions', () => ({ useInboxQuestions: () => [] }))
mock.module('../../components/agent/AgentAvatar', () => ({ AgentAvatar: () => null }))
mock.module('../../components/channels/channelParts', () => ({ ChatIcon: () => null }))

const { SearchResults } = await import('../../components/session-search/SearchResults')
const { useAskBerga } = await import('./useAskBerga')
const { ASK_BERGA_ID } = await import('./askBergaCommand')
const { createRoot } = await import('react-dom/client')

type Reply = { ok: true; value: unknown } | { ok: false; status: number; message: string }

let reply: () => Promise<Reply>
const calls: unknown[] = []
const events: string[] = []

Object.assign(dom, {
  api: {
    mexericaSearchMessages: () => Promise.resolve({ ok: false, status: 404, message: 'Not Found' }),
    mexericaBerga: (_team: string, op: unknown) => {
      calls.push(op)

      return reply()
    },
  },
})

const input = createRef<HTMLInputElement>()

function Search({ typed, mode = 'sessions' }: { typed: string; mode?: 'sessions' | 'people' }) {
  const berga = useAskBerga({
    teamId: 't1',
    userId: 'u1',
    typed,
    offered: mode === 'sessions',
    onAsk: (sessionId, text) => events.push(`ask:${sessionId}:${text}`),
    onConnectComputer: () => events.push('computers'),
  })

  return createElement(
    'div',
    null,
    createElement('input', { ref: input }),
    createElement(SearchResults, {
      teamId: 't1',
      userId: 'u1',
      teamName: 'Time',
      mode,
      query: typed,
      owner: null,
      ask: berga.ask,
      inputRef: input,
      pending: false,
      loadPeople: () => Promise.resolve([]),
      onChoosePerson: () => {},
      onOpen: (id: string) => events.push(`open:${id}`),
      onCommand: (id: string) => (id === ASK_BERGA_ID ? berga.run() : events.push(id)),
    }),
  )
}

async function render(typed: string, mode?: 'people') {
  const container = dom.document.createElement('div')

  dom.document.body.replaceChildren(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => root.render(createElement(Search, { typed, mode })))

  return {
    text: () => container.textContent ?? '',
    options: () => [...container.querySelectorAll('[role="option"]')],
    press: (key: string) =>
      act(async () => {
        input.current?.dispatchEvent(
          new dom.KeyboardEvent('keydown', { key, bubbles: true }) as unknown as Event,
        )
        await new Promise((resolve) => setTimeout(resolve, 0))
      }),
    unmount: () => act(async () => root.unmount()),
  }
}

beforeEach(() => {
  enabled = true
  loading = false
  found = []
  toasts.length = 0
  calls.length = 0
  events.length = 0
  reply = () => Promise.resolve({ ok: true, value: { sessionId: 'berga-1' } })
})

const task = {
  conversation: {
    sessionId: 'task-1',
    title: 'Zebra listrada',
    firstMessage: '',
    messageCount: 0,
    createdAt: '2026-12-12T00:00:00Z',
    lastActiveAt: '2026-12-12T00:00:00Z',
  },
}

test('from two characters the first line asks Berga, even with no result', async () => {
  const one = await render('z')

  assert.equal(one.text().includes('Ask Berga'), false)
  await one.unmount()
  const two = await render('zebra listrada')

  assert.ok(two.options()[0]?.textContent?.includes('Ask Berga'))
  assert.ok(two.options()[0]?.textContent?.includes('zebra listrada'))
  await two.press('Enter')
  assert.deepEqual(events, ['ask:berga-1:zebra listrada'])
  assert.deepEqual(
    calls.map((call) => (call as { kind: string }).kind),
    ['chat'],
  )
  await two.unmount()
})

test('with results Enter opens the first one, and the arrow up reaches Berga', async () => {
  found = [task]
  const view = await render('zebra')

  await view.press('Enter')
  assert.deepEqual(events, ['open:task-1'])
  await view.press('ArrowUp')
  await view.press('Enter')
  assert.deepEqual(events, ['open:task-1', 'ask:berga-1:zebra'])
  await view.unmount()
})

test('while the search still runs, Enter alone does not ask Berga', async () => {
  loading = true
  const view = await render('zebra')

  await view.press('Enter')
  assert.deepEqual(calls, [])
  await view.press('ArrowDown')
  await view.press('Enter')
  assert.deepEqual(events, ['ask:berga-1:zebra'])
  await view.unmount()
})

test('with no computer the line says so and the next Enter connects one', async () => {
  reply = () => Promise.resolve({ ok: false, status: 409, message: 'no computer' })
  const view = await render('zebra')

  await view.press('Enter')
  assert.ok(view.text().includes('Berga needs a computer'))
  assert.deepEqual(events, [])
  await view.press('Enter')
  assert.deepEqual(events, ['computers'])
  assert.equal(calls.length, 1)
  await view.unmount()
})

test('a failure keeps the search as it was, to try again', async () => {
  reply = () => Promise.resolve({ ok: false, status: 503, message: 'later' })
  const view = await render('zebra')

  await view.press('Enter')
  assert.deepEqual(toasts, ['Could not open Berga'])
  assert.ok(view.text().includes('zebra'))
  reply = () => Promise.resolve({ ok: true, value: { sessionId: 'berga-1' } })
  await view.press('Enter')
  assert.deepEqual(events, ['ask:berga-1:zebra'])
  await view.unmount()
})

test('a server without Berga and the people search show no such line', async () => {
  enabled = false
  const without = await render('zebra')

  assert.equal(without.text().includes('Ask Berga'), false)
  await without.unmount()
  enabled = true
  const people = await render('zebra', 'people')

  assert.equal(people.text().includes('Ask Berga'), false)
  await people.unmount()
})
