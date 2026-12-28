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

mock.module('../../api.ts', {
  namedExports: {
    api: {
      agentListConversations: async (_team: string, options: Options) => {
        if (down) throw new Error('timed out')
        cursors.push(options.cursor)
        if (options.kind || options.scope !== 'mine') return { conversations: [], nextCursor: null }
        const from = Number(options.cursor ?? 0)

        return {
          conversations: server.slice(from, from + 100),
          nextCursor: from + 100 < server.length ? String(from + 100) : null,
        }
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
const { agentSessionsQuery } = await import('../../components/sidebar/agentSessions.ts')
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

  list.change('c240', { readSeq: 2, activeRun: null })
  await relistChat(list.client, 't', 'c240')
  assert.deepEqual(details, ['c240'])
  assert.deepEqual(cursors, PAGES)
  assert.equal(list.row('c240')?.readSeq, 2)
  assert.equal(list.row('c240')?.activeRun, null)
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
