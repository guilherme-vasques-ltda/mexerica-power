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
// Holds back every page after the first, and then fails it.
let laterPages: Promise<void> | undefined
let laterFails = false

mock.module('../../api', () => ({
  api: {
    mexericaTaskCompletion: async () => ({ supported: true, enabled: true }),
    agentSetConversationLifecycle: async (sessionId: string) => {
      rows = rows.map((row) => (row.sessionId === sessionId ? { ...row, lifecycle: DONE } : row))

      return { lifecycle: DONE }
    },
    agentListConversations: async (_team: string, options: Options) => {
      listed.push(options)
      const own = options.scope === 'mine' && !options.kind ? rows : []
      const kept = own.filter(
        ({ lifecycle }) => options.lifecycle !== 'active' || !lifecycle.settledAt,
      )

      const from = Number(options.cursor ?? 0)

      if (from) await laterPages
      if (from && laterFails) throw new Error('timeout')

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
const { useConversationLifecycleActions } = await import('./queries')
const { createRoot } = await import('react-dom/client')

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))
const row = (sessionId: string, lifecycle = ACTIVE): Row => ({
  sessionId,
  lastActiveAt: '2026-12-20T09:00:00.000Z',
  lifecycle,
})
const shown: (string[] | undefined)[] = []
// What the Inbox badge counts, and whether the sidebar says more rows may come.
const counted: { badge: number | undefined; partial: boolean }[] = []
let team = 'team'
const actions: ReturnType<typeof useConversationLifecycleActions>[] = []

function Sidebar() {
  actions.push(useConversationLifecycleActions(team))
  // The Inbox badge reads the whole list next to the sidebar's own.
  const badge = useAgentSessions(team).data?.length
  const listing = useSidebarLifecycleListing(team)

  counted.push({ badge, partial: listing.partial })
  shown.push(listing.listing.data?.map(({ sessionId }) => sessionId))

  return null
}

async function open(keep = false) {
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(QueryClientProvider, { client: queryClient }, createElement(Sidebar)),
    ),
  )
  await settle()
  await settle()
  if (!keep) listed = []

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
  laterPages = undefined
  laterFails = false
  team = 'team'
})

/** `count` rows, newest first, the last of them done. */
const many = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    ...row(`t${String(index)}`, index === count - 1 ? DONE : ACTIVE),
    lastActiveAt: new Date(Date.UTC(2026, 11, 20) - index * 60_000).toISOString(),
  }))
const later = () => listed.filter(({ cursor }) => cursor)

test('a long list shows its newest rows at once, and one listing alone reads the other pages', async () => {
  const pages = Promise.withResolvers<void>()

  laterPages = pages.promise
  rows = many(250)
  const close = await open(true)

  try {
    // The page's last row may be followed by one as recent, so it waits for the next page.
    assert.equal(shown.at(-1)?.length, 99)
    assert.deepEqual(counted.at(-1), { badge: undefined, partial: true }, 'nothing counts them')
    assert.equal(listed.length, 5, 'four first pages and the second of one')
    pages.resolve()
    await settle()
    await settle()
    assert.equal(shown.at(-1)?.length, 249)
    assert.deepEqual(counted.at(-1), { badge: 250, partial: false })
    assert.equal(later().length, 2, 'each later page once')
    // The filtered list goes on from these rows with its own first pages.
    assert.equal(listed.filter(({ lifecycle }) => lifecycle === 'active').length, 4)
    // No row left once shown, and the newest stayed in place.
    const lengths = shown.slice(shown.findIndex(Boolean)).map((ids) => ids?.length ?? 0)

    assert.deepEqual(
      lengths,
      lengths.toSorted((a, b) => a - b),
    )
  } finally {
    await close()
  }
})

test('a later page that fails keeps the newest rows, and the next poll reads the list again', async () => {
  laterFails = true
  rows = many(250)
  const close = await open(true)

  try {
    await act(() => new Promise((resolve) => setTimeout(resolve, 1_200)))
    assert.equal(shown.at(-1)?.length, 99)
    assert.deepEqual(counted.at(-1), { badge: undefined, partial: true })
    laterFails = false
    await poll()
    await settle()
    assert.equal(shown.at(-1)?.length, 249)
    assert.deepEqual(counted.at(-1), { badge: 250, partial: false })
  } finally {
    await close()
  }
})

test('a Task marked done while the later pages arrive does not come back with them', async () => {
  const pages = Promise.withResolvers<void>()

  laterPages = pages.promise
  rows = many(250)
  const close = await open(true)

  try {
    assert.ok(shown.at(-1)?.includes('t3'))
    await act(() => actions.at(-1)?.setState('t3', { state: 'settled' }))
    await settle()
    const since = shown.length

    pages.resolve()
    await settle()
    await settle()
    assert.equal(shown.at(-1)?.length, 248)
    assert.ok(shown.slice(since).every((ids) => !ids?.includes('t3')))
  } finally {
    await close()
  }
})

test('newest rows that are all done are still loading, not an empty list', async () => {
  const pages = Promise.withResolvers<void>()

  laterPages = pages.promise
  rows = many(150).map((each, index) => ({ ...each, lifecycle: index < 120 ? DONE : ACTIVE }))
  const close = await open(true)

  try {
    assert.equal(shown.at(-1), undefined)
    pages.resolve()
    await settle()
    await settle()
    assert.equal(shown.at(-1)?.length, 30)
  } finally {
    await close()
  }
})

test('leaving the team while its pages arrive stops them, and none of its rows follow', async () => {
  const pages = Promise.withResolvers<void>()

  laterPages = pages.promise
  rows = many(350)
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const render = () =>
    act(() =>
      root.render(
        createElement(QueryClientProvider, { client: queryClient }, createElement(Sidebar)),
      ),
    )

  await render()
  await settle()
  assert.equal(shown.at(-1)?.length, 99)
  team = 'other'
  rows = [row('b')]
  await render()
  await settle()
  assert.deepEqual(shown.at(-1), ['b'])
  listed = []
  pages.resolve()
  await settle()
  try {
    assert.equal(later().length, 0, 'the third page is not asked for')
    assert.deepEqual(shown.at(-1), ['b'])
    assert.equal(queryClient.getQueryData(queryKeys.agentSessions('team')), undefined)
  } finally {
    await act(() => root.unmount())
  }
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
