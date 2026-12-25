import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, createRef } from 'react'

import type { AgentConversation } from '../../api.ts'
import type { SessionVisit } from '../../lib/sessionHistory.ts'

const dom = new Window({ url: 'http://localhost' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('../../lib/searchAnalytics', () => ({ trackSearch: () => {} }))
mock.module('../../views/inbox/useInboxQuestions', () => ({ useInboxQuestions: () => [] }))
mock.module('../agent/AgentAvatar', () => ({ AgentAvatar: () => null }))
mock.module('../channels/channelParts', () => ({ ChatIcon: () => null }))

const { SearchResults } = await import('./SearchResults')
const { queryClient } = await import('../../lib/query/client.ts')
const { queryKeys } = await import('../../lib/query/keys.ts')
const { recordSessionVisit, resetSessionHistorySyncState } =
  await import('../../lib/sessionHistory.ts')
const { retitleChat } = await import('../sidebar/agentSessions.ts')
const { createRoot } = await import('react-dom/client')

const bot = (sessionId: string, title: string) =>
  ({
    sessionId,
    title,
    kind: 'channel',
    firstMessage: '',
    lastActiveAt: '2026-12-12T00:00:00Z',
  }) as AgentConversation

/** The chats the server still lets the person open; the recents it answers hold no other. */
let readable: Map<string, AgentConversation>
let recents: SessionVisit[]
let reads: string[]
/** While set, a read of one chat waits as on a slow network. */
let slow: Promise<void> | null

const listInSidebar = (teamId: string, rows: AgentConversation[]) =>
  queryClient.setQueryData(queryKeys.agentSessions(teamId), rows)
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 5)))
const synced = () =>
  Promise.resolve({ visits: recents.filter((recent) => readable.has(recent.sessionId)) })

beforeEach(() => {
  const rows = [bot('aurora', 'Aurora'), bot('caju', 'Caju')]

  readable = new Map(rows.map((row) => [row.sessionId, row]))
  recents = []
  reads = []
  slow = null
  dom.localStorage.clear()
  resetSessionHistorySyncState()
  queryClient.clear()
  listInSidebar('t1', rows)
  ;(dom as unknown as { api: unknown }).api = {
    agentGetConversation: async (sessionId: string) => {
      reads.push(sessionId)
      await slow
      const row = readable.get(sessionId)

      if (!row) throw Object.assign(new Error('Conversation not found'), { code: 'not_found' })

      return row
    },
    mexericaListSessionRecents: synced,
    mexericaRecordSessionRecent: (_team: string, sessionId: string, openedAt: number) => {
      recents = [{ sessionId, openedAt }, ...recents.filter((v) => v.sessionId !== sessionId)]

      return synced()
    },
  }
})

/** Opens a chat, a moment after the one opened before it. */
async function visit(teamId: string, userId: string, sessionId: string) {
  recordSessionVisit(userId, teamId, sessionId)
  await settle()
}

async function openSearch(teamId: string, userId: string) {
  const container = dom.document.createElement('div')
  const input = dom.document.createElement('input')
  const opened: string[] = []
  const inputRef = createRef<HTMLInputElement>()

  inputRef.current = input as unknown as HTMLInputElement
  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(SearchResults, {
        teamId,
        userId,
        teamName: 'Time',
        mode: 'sessions',
        query: '',
        owner: null,
        inputRef,
        pending: false,
        loadPeople: () => Promise.resolve([]),
        onChoosePerson: () => {},
        onOpen: (id: string) => opened.push(id),
        onCommand: () => {},
      }),
    ),
  )

  return {
    text: () => container.textContent ?? '',
    enter: () => {
      act(
        () =>
          void input.dispatchEvent(
            new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
          ),
      )

      return opened
    },
    close: () => act(() => root.unmount()),
  }
}

test('Enter right after ⌘K opens the chat visited last, not the first one of the list before', async () => {
  await visit('t1', 'u-enter', 'aurora')
  const before = await openSearch('t1', 'u-enter')

  await settle()
  await before.close()
  await visit('t1', 'u-enter', 'caju')
  slow = new Promise(() => {})
  const search = await openSearch('t1', 'u-enter')

  assert.deepEqual(search.enter(), ['caju'])
  await search.close()
})

test('the rows are the ones this team lists, with a name just changed in the sidebar', async () => {
  // The same chat in another team's cache must never lend its row.
  listInSidebar('t2', [bot('aurora', 'De outra equipe'), bot('lume', 'Lume')])
  await retitleChat(queryClient, 't1', 'aurora', 'Aurora nova')
  await visit('t1', 'u-rows', 'aurora')
  const search = await openSearch('t1', 'u-rows')

  assert.ok(search.text().includes('Aurora nova'))
  assert.equal(search.text().includes('De outra equipe'), false)
  assert.deepEqual(reads, [])
  await search.close()

  // Listed only in t2: asked for in t1, where the server refuses it.
  localStorage.setItem(
    'nuphos.sessionHistory.["u-rows","t1"]',
    JSON.stringify([{ sessionId: 'lume', openedAt: 1 }]),
  )
  const refused = await openSearch('t1', 'u-rows')

  await settle()
  assert.deepEqual(reads, ['lume'])
  assert.equal(refused.text().includes('Lume'), false)
  await refused.close()
})

test('a chat the person can no longer open leaves the list though the sidebar still lists it', async () => {
  await visit('t1', 'u-lost', 'aurora')
  await visit('t1', 'u-lost', 'caju')
  readable.delete('caju')
  const search = await openSearch('t1', 'u-lost')

  await settle()
  assert.ok(search.text().includes('Aurora'))
  assert.equal(search.text().includes('Caju'), false)
  await search.close()
})
