import assert from 'node:assert/strict'
import { test } from 'node:test'

import { InfiniteQueryObserver, QueryClient } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query/keys.ts'

import { archivedChatsAccessQuery, archivedChatsQuery } from './query.ts'

import type { AgentConversationsPage } from '../../api/agent-types.ts'

const measuredPage = (bytes: number, more = false): AgentConversationsPage => ({
  conversations: [],
  hasMore: more,
  nextCursor: more ? 'next' : null,
  archivedStorage: { fixture: { bytes, partial: false } },
})

function refused(code: string) {
  return new Error(
    `Error invoking remote method 'atlas:list': __ATLAS_API_ERROR__${JSON.stringify({ code, message: 'Access denied' })}`,
  )
}

function observe(client: QueryClient, team = 'team', user = 'user', filter = '', storage = true) {
  const reads: {
    cursor: string | undefined
    resolve: (page: AgentConversationsPage) => void
    reject: (error: Error) => void
  }[] = []
  const options = archivedChatsQuery(
    team,
    user,
    filter,
    0,
    storage,
    (_team, args) =>
      new Promise((resolve, reject) => reads.push({ cursor: args?.cursor, resolve, reject })),
  )
  const observer = new InfiniteQueryObserver(client, options)
  const unsubscribe = observer.subscribe(() => {})

  return { reads, observer, unsubscribe, options, key: options.queryKey }
}

for (const [action, code] of [
  ['fetchNextPage', 'forbidden'],
  ['refetch', 'team_out_of_scope'],
] as const) {
  test(`${action}: a team refusal discards previously loaded archive pages`, async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { observer, reads, key, unsubscribe } = observe(client)

    try {
      const initial = observer.refetch()

      reads[0].resolve(measuredPage(2400, true))
      assert.equal((await initial).data?.pages[0].archivedStorage?.fixture.bytes, 2400)

      const request = observer[action]()

      assert.equal(reads[1].cursor, action === 'fetchNextPage' ? 'next' : undefined)
      reads[1].reject(refused(code))
      await request

      assert.deepEqual(client.getQueryData(key), { pages: [], pageParams: [] })
      assert.equal(client.getQueryData(archivedChatsAccessQuery('team', 'user').queryKey), 1)
      assert.equal(observer.getCurrentResult().hasNextPage, false)

      const retry = observer.refetch()

      assert.equal(reads[2].cursor, undefined)
      reads[2].resolve(measuredPage(7200))
      assert.deepEqual((await retry).data?.pages, [{ ...measuredPage(7200), accessRevision: 1 }])
    } finally {
      unsubscribe()
      client.clear()
    }
  })
}

test('a transport error keeps the authorized pages; a legacy response needs no storage field', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const { observer, reads, unsubscribe } = observe(client)

  try {
    const initial = observer.refetch()

    reads[0].resolve(measuredPage(2400, true))
    await initial

    const more = observer.fetchNextPage()

    reads[1].reject(new TypeError('Failed to fetch: forbidden'))
    assert.equal((await more).isFetchNextPageError, true)
    assert.equal(observer.getCurrentResult().data?.pages[0].archivedStorage?.fixture.bytes, 2400)
    assert.equal(client.getQueryData(archivedChatsAccessQuery('team', 'user').queryKey), undefined)

    const retry = observer.refetch()

    reads[2].resolve({ conversations: [], hasMore: false, nextCursor: null })
    assert.deepEqual((await retry).data?.pages, [
      { conversations: [], hasMore: false, nextCursor: null, accessRevision: 0 },
    ])
  } finally {
    unsubscribe()
    client.clear()
  }
})

test('a refusal clears all variants of only its own scope and fences late responses', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
  })
  const detail = observe(client)
  const sidebar = observe(client, 'team', 'user', '', false)
  const search = observe(client, 'team', 'user', 'other')
  const otherUser = observe(client, 'team', 'different-user')
  const otherTeam = observe(client, 'different-team')
  const fixtures = [detail, sidebar, search, otherUser, otherTeam]

  try {
    for (const [i, fixture] of fixtures.entries()) {
      const request = fixture.observer.refetch()

      fixture.reads[0].resolve(measuredPage(i + 1, true))
      await request
    }

    const lateSuccess = detail.observer.fetchNextPage()
    const lateDenial = search.observer.fetchNextPage()
    const denial = sidebar.observer.refetch()

    sidebar.reads[1].reject(refused('forbidden'))
    await Promise.all([denial, lateSuccess, lateDenial])

    const scope = { queryKey: queryKeys.archivedChats('team', 'user') }

    assert.equal(client.getQueriesData(scope).length, 3)
    for (const [, data] of client.getQueriesData(scope))
      assert.deepEqual(data, { pages: [], pageParams: [] })
    assert.equal(
      otherUser.observer.getCurrentResult().data?.pages[0].archivedStorage?.fixture.bytes,
      4,
    )
    assert.equal(
      otherTeam.observer.getCurrentResult().data?.pages[0].archivedStorage?.fixture.bytes,
      5,
    )

    detail.observer.setOptions(otherUser.options)
    assert.equal(
      detail.observer.getCurrentResult().data?.pages[0].archivedStorage?.fixture.bytes,
      4,
    )
    detail.observer.setOptions(otherTeam.options)
    assert.equal(
      detail.observer.getCurrentResult().data?.pages[0].archivedStorage?.fixture.bytes,
      5,
    )
    detail.observer.setOptions(detail.options)
    assert.deepEqual(detail.observer.getCurrentResult().data?.pages, [])

    const fresh = detail.observer.refetch()

    detail.reads[2].resolve(measuredPage(9000))
    await fresh
    detail.reads[1].resolve(measuredPage(123456))
    search.reads[1].reject(refused('team_out_of_scope'))
    await new Promise((resolve) => setImmediate(resolve))

    assert.deepEqual(detail.observer.getCurrentResult().data?.pages, [
      { ...measuredPage(9000), accessRevision: 1 },
    ])
    assert.deepEqual(search.observer.getCurrentResult().data?.pages, [])
    assert.equal(client.getQueryData(archivedChatsAccessQuery('team', 'user').queryKey), 1)
  } finally {
    for (const { unsubscribe } of fixtures) unsubscribe()
    client.clear()
  }
})
