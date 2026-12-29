import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { QueryObserver } from '@tanstack/react-query'

import type { AgentConversation } from '../../api/agent-types.ts'

type Options = { cursor?: string; kind?: string; scope: string }

// The server: 250 chats of the viewer's own, newest first, in pages of 100.
let server: AgentConversation[] = []
let cursors: (string | undefined)[] = []
let details: string[] = []
let down = false
// Holds back the pages after the first, already read.
let laterPages: Promise<void> | undefined

mock.module('../../api.ts', {
  namedExports: {
    api: {
      agentListConversations: async (_team: string, options: Options) => {
        if (down) throw new Error('timed out')
        cursors.push(options.cursor)
        if (options.kind || options.scope !== 'mine') return { conversations: [], nextCursor: null }
        const from = Number(options.cursor ?? 0)
        const page = {
          conversations: server.slice(from, from + 100),
          nextCursor: from + 100 < server.length ? String(from + 100) : null,
        }

        if (from) await laterPages

        return page
      },
      agentGetConversation: async (sessionId: string) => {
        if (down) throw new Error('timed out')
        details.push(sessionId)
        const row = server.find((chat) => chat.sessionId === sessionId)

        if (!row) throw new Error('not found')

        return { ...row, messages: [] }
      },
    },
  },
})

const { createQueryClient } = await import('../../lib/query/client.ts')
const { queryKeys } = await import('../../lib/query/keys.ts')
const { agentSessionsQuery, removeChat } = await import('../../components/sidebar/agentSessions.ts')
const { applyChange } = await import('../../components/channels/agentChanges.ts')
const { relistChat } = await import('./relistChat.ts')

const PAGES = [undefined, undefined, undefined, undefined]
const EVERY_PAGE = [...PAGES, '100', '200']
const key = queryKeys.agentSessions('t')

/** The whole list on screen, read once; `change` edits one chat on the server. */
async function shown() {
  down = false
  server = Array.from(
    { length: 250 },
    (_, i) =>
      ({
        sessionId: `c${i}`,
        lastActiveAt: new Date(1e12 - i * 1000).toISOString(),
        activitySeq: 2,
        readSeq: 1,
        activeRun: { streamId: 's', startedAt: null },
      }) as AgentConversation,
  )
  const client = createQueryClient()
  const stop = new QueryObserver(client, agentSessionsQuery('t')).subscribe(() => {})

  await client.refetchQueries({ queryKey: key })
  cursors = []
  details = []

  return {
    client,
    row: (id: string) =>
      client.getQueryData<AgentConversation[]>(key)?.find((chat) => chat.sessionId === id),
    change: (id: string, fields: Partial<AgentConversation>) => {
      server = server.map((chat) => (chat.sessionId === id ? { ...chat, ...fields } : chat))
    },
    leave: stop,
    end: () => {
      stop()
      client.clear()
    },
  }
}

test('a chat on the first page, or a new one, reads the first pages only', async () => {
  const list = await shown()

  list.change('c5', { readSeq: 2 })
  await relistChat(list.client, 't', 'c5')
  server = [{ ...server[0], sessionId: 'new', lastActiveAt: '2030-01-01T00:00:00Z' }, ...server]
  await relistChat(list.client, 't', 'new')
  assert.deepEqual(cursors, [...PAGES, ...PAGES])
  assert.deepEqual(details, [])
  assert.equal(list.row('c5')?.readSeq, 2)
  assert.ok(list.row('new'))
  assert.equal(list.client.getQueryData<AgentConversation[]>(key)?.length, 251)
  list.end()
})

test('a chat past the first page gets its read state and run from its own read', async () => {
  const list = await shown()

  list.change('c240', { readSeq: 2, activeRun: null, title: 'Renamed' })
  await relistChat(list.client, 't', 'c240')
  assert.deepEqual(details, ['c240'])
  assert.deepEqual(cursors, PAGES)
  assert.equal(list.row('c240')?.readSeq, 2)
  assert.equal(list.row('c240')?.activeRun, null)
  assert.equal(list.row('c240')?.title, 'Renamed')
  list.end()
})

test('a chat that left the list, or was never in it, reads every page', async () => {
  const list = await shown()

  list.change('c240', { archivedAt: '2030-01-01T00:00:00Z' })
  await relistChat(list.client, 't', 'c240')
  assert.deepEqual(cursors, EVERY_PAGE)
  assert.equal(list.row('c240'), undefined)
  cursors = []
  await relistChat(list.client, 't', 'unlisted')
  assert.deepEqual(cursors, [...PAGES, ...EVERY_PAGE])
  list.end()
})

test('a full list still pending, or cut off by a dropped connection, stays full', async () => {
  const list = await shown()

  void list.client.invalidateQueries({ queryKey: key })
  await relistChat(list.client, 't', 'c240')
  assert.deepEqual(cursors.slice(-6), EVERY_PAGE, 'an archive asked for every page')

  down = true
  await relistChat(list.client, 't', 'c240')
  assert.equal(list.client.getQueryData<AgentConversation[]>(key)?.length, 250, 'the rows stay')
  down = false
  cursors = []
  await list.client.refetchQueries({ queryKey: key })
  assert.deepEqual(cursors, EVERY_PAGE)
  list.end()
})

test('a list no screen shows is read in full when one does', async () => {
  const list = await shown()
  const other = agentSessionsQuery('t', 'active')

  await list.client.fetchQuery(other)
  cursors = []
  await relistChat(list.client, 't', 'c5')
  assert.deepEqual(cursors, PAGES)
  assert.equal(list.client.getQueryState(other.queryKey)?.isInvalidated, true)
  assert.equal(list.client.getQueryState(key)?.isInvalidated, false)
  list.end()
})

test('five minutes after the last full list, the next one is full again', async (t) => {
  const list = await shown()

  await relistChat(list.client, 't', 'c5')
  assert.deepEqual(cursors, PAGES)
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 5 * 60_000 })
  cursors = []
  await relistChat(list.client, 't', 'c5')
  await relistChat(list.client, 't', 'c5')
  assert.deepEqual(cursors, [...EVERY_PAGE, ...PAGES])
  list.end()
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

test('a row past the first page follows a change made on another device', async () => {
  const list = await shown()
  const pushed = (sessionId: string, listedRow?: 'changed' | 'restored') =>
    applyChange(list.client, { teamId: 't', sessionId, ...(listedRow && { listedRow }) })

  list.change('c240', { title: 'Renamed' })
  pushed('c240', 'changed')
  await settle()
  assert.deepEqual(cursors, EVERY_PAGE)
  assert.equal(list.row('c240')?.title, 'Renamed')

  const kept = server

  server = server.filter((chat) => chat.sessionId !== 'c240')
  pushed('c240', 'changed')
  await settle()
  assert.equal(list.row('c240'), undefined, 'archived')
  server = kept
  pushed('c240', 'restored')
  await settle()
  assert.ok(list.row('c240'), 'and back')

  cursors = []
  pushed('c240')
  pushed('c5', 'changed')
  pushed('just-created', 'changed')
  await settle()
  assert.deepEqual(cursors, [], 'activity, the first page and a new chat are left to the poll')
  list.end()
})

test('many rows changed at once read every page twice, not once each', async () => {
  const list = await shown()

  for (let i = 150; i < 250; i++)
    applyChange(list.client, { teamId: 't', sessionId: `c${i}`, listedRow: 'changed' })
  await settle()
  assert.deepEqual(cursors.toSorted(), [...EVERY_PAGE, ...EVERY_PAGE].toSorted())
  list.end()
})

test('a change heard without a connection is read once it is back', async () => {
  const list = await shown()

  list.change('c240', { title: 'Renamed' })
  down = true
  applyChange(list.client, { teamId: 't', sessionId: 'c240', listedRow: 'changed' })
  await new Promise((resolve) => setTimeout(resolve, 1200))
  assert.equal(list.client.getQueryData<AgentConversation[]>(key)?.length, 250, 'the rows stay')
  down = false
  await list.client.refetchQueries({ queryKey: key })
  assert.equal(list.row('c240')?.title, 'Renamed')
  list.end()
})

test('a chat opened and archived at once stays out of the list', async () => {
  const list = await shown()
  const opened = relistChat(list.client, 't', 'c240')

  server = server.filter((chat) => chat.sessionId !== 'c240')
  await removeChat(list.client, 't', 'c240')
  await opened
  await settle()
  assert.equal(list.row('c240'), undefined)
  assert.equal(list.client.getQueryData<AgentConversation[]>(key)?.length, 249)
  list.end()
})

test('a team left while its chat is read keeps its rows and touches no other team', async () => {
  const list = await shown()
  const other = agentSessionsQuery('u')

  await list.client.fetchQuery(other)
  const before = list.client.getQueryState(other.queryKey)?.dataUpdatedAt
  const reading = relistChat(list.client, 't', 'c240')

  list.leave()
  await reading
  assert.equal(list.client.getQueryData<AgentConversation[]>(key)?.length, 250)
  assert.equal(list.client.getQueryState(key)?.isInvalidated, true, 'read in full when shown again')
  assert.equal(list.client.getQueryState(other.queryKey)?.dataUpdatedAt, before)
  assert.equal(list.client.getQueryState(other.queryKey)?.isInvalidated, false)
  list.end()
})

test('a push while the first listing still pages is not lost: the list is read once more', async () => {
  const list = await shown()
  const pages = Promise.withResolvers<void>()

  list.client.clear()
  laterPages = pages.promise
  const stop = new QueryObserver(list.client, agentSessionsQuery('t')).subscribe(() => {})

  // The second page is read, and on its way, when its row changes on another device.
  while (!cursors.includes('100')) await new Promise((resolve) => setTimeout(resolve))
  list.change('c150', { title: 'Renamed' })
  applyChange(list.client, { teamId: 't', sessionId: 'c150', listedRow: 'changed' })
  pages.resolve()
  laterPages = undefined
  while (list.client.isFetching() || cursors.length < 6)
    await new Promise((resolve) => setTimeout(resolve, 5))
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(list.row('c150')?.title, 'Renamed')
  assert.deepEqual(cursors, [...EVERY_PAGE, ...EVERY_PAGE])
  stop()
  list.end()
})
