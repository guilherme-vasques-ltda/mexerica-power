// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { QueryObserver } from '@tanstack/react-query'

import type { AgentConversation } from '../../api/agent-types.ts'

type Page = { conversations: AgentConversation[]; nextCursor: string | null }
// The next listing's rows; the four listings of one load all read them, channels excluded.
let next: () => Promise<AgentConversation[]> = async () => []
let respond = async (options: { kind?: string }): Promise<Page> => ({
  conversations: options.kind ? [] : await next(),
  nextCursor: null,
})

mock.module('../../api.ts', {
  namedExports: {
    api: {
      agentListConversations: (_team: string, options: { kind?: string }) => respond(options),
    },
  },
})

const { createQueryClient } = await import('../../lib/query/client.ts')
const { queryKeys } = await import('../../lib/query/keys.ts')
const { agentSessionsQuery, removeChat, restoreChat, retitleChat, setChatInstructions } =
  await import('./agentSessions.ts')

const chat = (sessionId: string, lastActiveAt: string) =>
  ({ sessionId, lastActiveAt }) as AgentConversation
const settle = () => new Promise((resolve) => setImmediate(resolve))

/** The Chats list as a screen shows it, loaded once with `rows`. */
async function shown(rows: AgentConversation[]) {
  next = async () => rows
  const client = createQueryClient()
  const observer = new QueryObserver(client, agentSessionsQuery('t'))
  const stop = observer.subscribe(() => {})

  await settle()

  return { client, ids: () => observer.getCurrentResult().data?.map((row) => row.sessionId), stop }
}

test('an older listing after archive does not bring the row back', async () => {
  const list = await shown([chat('a', '2'), chat('b', '1')])
  const older = Promise.withResolvers<AgentConversation[]>()

  // A poll that started before the archive landed, so it still has the row.
  next = () => older.promise
  void list.client.refetchQueries({ queryKey: queryKeys.agentSessions('t') })
  await settle()
  next = async () => [chat('b', '1')]
  await removeChat(list.client, 't', 'a')
  older.resolve([chat('a', '2'), chat('b', '1')])
  await settle()
  assert.deepEqual(list.ids(), ['b'])
  list.stop()
  list.client.clear()
})

test('Undo lists the chat again at once, in activity order, before any listing has it', async () => {
  const list = await shown([chat('x', '3'), chat('z', '1')])
  const older = Promise.withResolvers<AgentConversation[]>()

  next = () => older.promise
  // Returns before the next listing lands, so Undo and the receipt never wait on the network.
  await restoreChat(list.client, 't', chat('y', '2'))
  assert.deepEqual(list.ids(), ['x', 'y', 'z'])
  older.resolve([chat('x', '3'), chat('y', '2'), chat('z', '1')])
  await settle()
  assert.deepEqual(list.ids(), ['x', 'y', 'z'])
  list.stop()
  list.client.clear()
})

test('a cached lifecycle probe, which holds a page, does not break the list changes', async () => {
  const list = await shown([])
  const probeKey = [...queryKeys.agentSessions('t'), 'lifecycle-probe']
  const page: Page = { conversations: [], nextCursor: null }

  list.client.setQueryData(probeKey, page)
  await removeChat(list.client, 't', 'a')
  await restoreChat(list.client, 't', chat('a', '1'))
  await retitleChat(list.client, 't', 'a', 'New name')
  await setChatInstructions(list.client, 't', 'a', 'New instructions')
  assert.deepEqual(list.client.getQueryData(probeKey), page)
  list.stop()
  list.client.clear()
})

test('a cancelled Chats listing stops paging', async () => {
  const list = await shown([chat('a', '1')])
  const firstPage = Promise.withResolvers<Page>()
  const cursors: (string | undefined)[] = []

  respond = (options: { cursor?: string }) => {
    cursors.push(options.cursor)

    return options.cursor
      ? Promise.resolve({ conversations: [], nextCursor: null })
      : firstPage.promise
  }
  void list.client.refetchQueries({ queryKey: queryKeys.agentSessions('t') })
  await settle()
  // An archive replaced it while its first pages were still loading, and more pages remain.
  await list.client.cancelQueries({ queryKey: queryKeys.agentSessions('t') })
  firstPage.resolve({ conversations: [], nextCursor: 'more' })
  await settle()
  assert.deepEqual(cursors, [undefined, undefined, undefined, undefined])
  list.stop()
  list.client.clear()
})

test('a poll reads each listing once; an invalidated listing reads every page', async () => {
  const list = await shown([chat('a', '2')])
  const cursors: (string | undefined)[] = []

  respond = async (options: { kind?: string; cursor?: string }) => {
    cursors.push(options.cursor)
    if (options.kind) return { conversations: [], nextCursor: null }

    return options.cursor
      ? { conversations: [chat('b', '1')], nextCursor: null }
      : { conversations: [chat('a', '2')], nextCursor: 'next' }
  }
  await list.client.refetchQueries({ queryKey: queryKeys.agentSessions('t') })
  assert.equal(cursors.length, 4, 'a poll reads only the first pages')

  cursors.length = 0
  await list.client.invalidateQueries({ queryKey: queryKeys.agentSessions('t') })
  assert.equal(cursors.filter((cursor) => cursor === 'next').length, 2, 'every later page again')
  assert.deepEqual(list.ids(), ['a', 'b'])
  list.stop()
  list.client.clear()
})

test('the server-filtered automatic list does not replace the legacy cache or hide rows locally', async () => {
  const client = createQueryClient()
  const requested: (boolean | undefined)[] = []

  respond = async (options: { taskCompletion?: boolean; kind?: string }) => {
    requested.push(options.taskCompletion)

    return { conversations: options.kind ? [] : [chat('task', '3')], nextCursor: null }
  }
  const legacy = agentSessionsQuery('t', 'active')
  const optedIn = agentSessionsQuery('t', 'active', true)

  assert.notDeepEqual(optedIn.queryKey, legacy.queryKey)
  await client.fetchQuery(legacy)
  assert.ok(requested.length > 0 && requested.every((value) => value === undefined))
  requested.length = 0
  assert.deepEqual(await client.fetchQuery(optedIn), [chat('task', '3')])
  assert.ok(requested.length > 0 && requested.every((value) => value === true))
  client.clear()
})

test('the rows stay only while the same list loads again with automatic completion', async () => {
  const client = createQueryClient()
  const held = Promise.withResolvers<Page>()
  let hold = false

  respond = async (options: { kind?: string }) =>
    hold
      ? held.promise
      : { conversations: options.kind ? [] : [chat('task', '3')], nextCursor: null }
  type Args = Parameters<typeof agentSessionsQuery>
  const cases: { from: Args; to: Args; kept: boolean }[] = [
    { from: ['t', 'active'], to: ['t', 'active', true], kept: true },
    { from: ['t', 'active', true], to: ['t', 'active'], kept: true },
    { from: ['t', 'active'], to: ['other', 'active'], kept: false },
    { from: ['t', 'active'], to: ['other', 'active', true], kept: false },
    { from: ['t', 'active', true], to: ['other', 'active', true], kept: false },
    { from: ['t'], to: ['other'], kept: false },
    { from: ['t', 'active', true], to: ['t', 'settled', true], kept: false },
    { from: ['t', 'active'], to: ['t', 'snoozed', true], kept: false },
    { from: ['t', 'settled', true], to: ['t', 'active'], kept: false },
    { from: ['t'], to: ['t', 'active', true], kept: false },
    { from: ['t', 'active', true], to: ['t'], kept: false },
  ]

  for (const { from, to, kept } of cases) {
    hold = false
    const observer = new QueryObserver(client, agentSessionsQuery(...from))
    const stop = observer.subscribe(() => {})

    await settle()
    assert.deepEqual(observer.getCurrentResult().data, [chat('task', '3')])
    hold = true
    observer.setOptions(agentSessionsQuery(...to))
    assert.deepEqual(
      observer.getCurrentResult().data,
      kept ? [chat('task', '3')] : undefined,
      `${JSON.stringify(from)} to ${JSON.stringify(to)}`,
    )
    // Kept rows only stand in: they are never stored as the new list's own answer.
    assert.equal(client.getQueryData(agentSessionsQuery(...to).queryKey), undefined)
    stop()
    client.clear()
  }
})

test('only a visible, focused sidebar sends one presence hint per listing', async () => {
  const original = respond
  const page = { visibilityState: 'visible', hasFocus: () => true }

  Object.defineProperty(globalThis, 'document', { value: page, configurable: true })
  let hints = 0

  respond = async (options) => {
    if ('desktopFocused' in options && options.desktopFocused) hints++

    return { conversations: [], nextCursor: null }
  }
  try {
    for (const mode of ['visible', 'hidden', 'blurred']) {
      page.visibilityState = mode === 'hidden' ? 'hidden' : 'visible'
      page.hasFocus = () => mode !== 'blurred'
      const listing = await shown([])

      listing.stop()
      listing.client.clear()
      assert.equal(hints, 1)
    }
  } finally {
    Reflect.deleteProperty(globalThis, 'document')
    respond = original
  }
})
