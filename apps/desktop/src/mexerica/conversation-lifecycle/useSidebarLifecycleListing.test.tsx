import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()

for (const [name, value] of Object.entries({
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })

const ACTIVE = { settledAt: null, snoozedUntil: null, wokeReason: null }
const DONE = { ...ACTIVE, settledAt: '2026-12-20T09:00:00.000Z' }

type Row = { sessionId: string; lastActiveAt: string; lifecycle: typeof ACTIVE }
type Options = {
  lifecycle?: string
  cursor?: string
  listedLifecycle?: boolean
  scope: string
  kind?: string
}

let rows: Row[] = []
// Whether the server says where its lifecycle filter puts each row.
let says = true
let listed: Options[] = []
// Holds back the filtered listing's answer, which was read before it is let go.
let late: Promise<void> | undefined
// The whole listing fails, as on a connection that drops requests.
let wholeFails = false

mock.module('../../api', () => ({
  api: {
    mexericaTaskCompletion: async () => ({ supported: true, enabled: true }),
    agentListConversations: async (_team: string, options: Options) => {
      listed.push(options)
      const own = options.scope === 'mine' && !options.kind ? rows : []
      const kept = own.filter(
        ({ lifecycle }) => options.lifecycle !== 'active' || !lifecycle.settledAt,
      )

      const from = Number(options.cursor ?? 0)

      if (options.lifecycle) await late
      else if (wholeFails) throw new Error('timeout')

      return {
        conversations: kept
          .slice(from, from + 100)
          .map((row) =>
            says && options.listedLifecycle ? { ...row, listedLifecycle: row.lifecycle } : row,
          ),
        nextCursor: kept.length > from + 100 ? String(from + 100) : null,
      }
    },
  },
  parseAtlasError: (error: unknown) => ({ code: undefined, message: String(error) }),
  decideErrorToast: () => ({ action: 'hide' }),
}))

const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { useAgentSessions } = await import('../../components/sidebar/agentSessions')
const { taskCompletionPreferenceKey } = await import('./taskCompletion')
const { useSidebarLifecycleListing } = await import('./useSidebarLifecycleListing')
const { createRoot } = await import('react-dom/client')

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))
const row = (sessionId: string, lifecycle = ACTIVE): Row => ({
  sessionId,
  lastActiveAt: '2026-12-20T09:00:00.000Z',
  lifecycle,
})
const shown: (string[] | undefined)[] = []

function Sidebar() {
  // The Inbox badge reads the whole list next to the sidebar's own.
  useAgentSessions('team')
  shown.push(useSidebarLifecycleListing('team').listing.data?.map(({ sessionId }) => sessionId))

  return null
}

async function open() {
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(QueryClientProvider, { client: queryClient }, createElement(Sidebar)),
    ),
  )
  await settle()
  await settle()
  listed = []

  return () => act(() => root.unmount())
}

/** One turn of the poll: every list on screen that asks for itself reads its first pages. */
async function poll() {
  await act(() =>
    queryClient.refetchQueries({ queryKey: queryKeys.agentSessions('team'), type: 'active' }),
  )
  await settle()
}

beforeEach(() => {
  queryClient.clear()
  rows = [row('a'), row('b')]
  says = true
  listed = []
  late = undefined
  wholeFails = false
})

test('one poll reads the four listings once, for the sidebar and the Inbox badge alike', async () => {
  const close = await open()

  try {
    assert.deepEqual(shown.at(-1), ['a', 'b'])
    // Marked done on another device.
    rows = [row('a'), row('b', DONE)]
    await poll()
    assert.equal(listed.length, 4)
    assert.deepEqual(shown.at(-1), ['a'])
    rows = [row('a'), row('b'), row('c')]
    await poll()
    assert.deepEqual(shown.at(-1), ['a', 'b', 'c'])
  } finally {
    await close()
  }
})

test('an older answer of its own, landing late, never replaces the newer shared rows', async () => {
  const held = Promise.withResolvers<void>()

  late = held.promise
  // Known before the lists load, so the sidebar's own request goes out next to the whole one.
  queryClient.setQueryData(taskCompletionPreferenceKey, { supported: true, enabled: true })
  const close = await open()

  try {
    rows = [row('a'), row('b', DONE)]
    await poll()
    assert.deepEqual(shown.at(-1), ['a'])
    held.resolve()
    await settle()
    assert.deepEqual(shown.at(-1), ['a'])
  } finally {
    await close()
  }
})

test('while the whole list fails, the sidebar asks for its own, then shares again', async () => {
  const close = await open()

  try {
    wholeFails = true
    rows = [row('a'), row('b', DONE)]
    await poll()
    await settle()
    assert.deepEqual(shown.at(-1), ['a'])
    wholeFails = false
    await poll()
    await settle()
    listed = []
    await poll()
    assert.equal(listed.length, 4)
    assert.deepEqual(shown.at(-1), ['a'])
  } finally {
    await close()
  }
})

test('an older server is asked for both lists, as before', async () => {
  says = false
  const close = await open()

  try {
    rows = [row('a', DONE), row('b')]
    await poll()
    assert.equal(listed.length, 8)
    assert.equal(listed.filter(({ lifecycle }) => lifecycle === 'active').length, 4)
    assert.deepEqual(shown.at(-1), ['b'])
  } finally {
    await close()
  }
})

test('past a page with a row done, the sidebar asks for its own list again at once', async () => {
  const active = Array.from({ length: 100 }, (_, index) => row(`t${String(index)}`))

  rows = active
  const close = await open()

  try {
    rows = [row('done', DONE), ...active]
    await poll()
    assert.equal(listed.filter(({ lifecycle }) => lifecycle === 'active').length, 4)
    assert.deepEqual(
      shown.at(-1),
      active.map(({ sessionId }) => sessionId),
    )
  } finally {
    await close()
  }
})
