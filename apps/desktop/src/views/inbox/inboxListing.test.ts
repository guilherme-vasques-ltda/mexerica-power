// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { QueryObserver } from '@tanstack/react-query'

import type { AgentConversation } from '../../api/agent-types.ts'

type Page = {
  conversations: AgentConversation[]
  nextCursor: string | null
  hasMore?: boolean
}
const pages: Promise<Page>[] = []

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: { addEventListener: () => {}, removeEventListener: () => {} },
})
const list = mock.fn((_team: string, _options: { includeOnboarding: boolean }) => pages.shift())

mock.module('../../api.ts', {
  namedExports: { api: { agentListConversations: list } },
})

const { createQueryClient } = await import('../../lib/query/client.ts')
const { inboxListingQuery, inboxListingTruncated, reloadListings } =
  await import('./inboxListing.ts')

const page = (sessionId: string) =>
  ({ conversations: [{ sessionId } as AgentConversation], nextCursor: null }) as Page

test('a slow older listing never replaces a newer one', async () => {
  const client = createQueryClient()
  const shown = new QueryObserver(client, inboxListingQuery('team'))
  const stop = shown.subscribe(() => {})
  const slow = Promise.withResolvers<Page>()

  pages.push(Promise.resolve(page('first')))
  await shown.refetch()
  pages.push(slow.promise, Promise.resolve(page('new')))
  void shown.refetch()
  await shown.refetch()
  slow.resolve(page('old'))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(shown.getCurrentResult().data?.[0]?.sessionId, 'new')
  stop()
  client.clear()
})

test('a question asked while a listing is loading is read once that listing lands', async () => {
  const client = createQueryClient()
  const shown = new QueryObserver(client, inboxListingQuery('team'))
  const stop = shown.subscribe(() => {})
  const loading = Promise.withResolvers<Page>()

  pages.push(Promise.resolve(page('first')))
  await shown.refetch()
  // A poll is under way when the question is asked, so it may not have it.
  pages.push(loading.promise, Promise.resolve(page('asked')))
  void shown.refetch()
  reloadListings(client)
  loading.resolve(page('first'))
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(shown.getCurrentResult().data?.[0]?.sessionId, 'asked')
  stop()
  client.clear()
})

test("a listing still loading for the team left behind does not hold back the shown team's", async () => {
  const client = createQueryClient()
  const stuck = Promise.withResolvers<Page>()

  pages.push(stuck.promise)
  const left = new QueryObserver(client, inboxListingQuery('left'))
  const stopLeft = left.subscribe(() => {})

  reloadListings(client)
  pages.push(Promise.resolve(page('first')))
  const shown = new QueryObserver(client, inboxListingQuery('shown'))
  const stop = shown.subscribe(() => {})

  await new Promise((resolve) => setImmediate(resolve))
  pages.push(Promise.resolve(page('asked')))
  reloadListings(client)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(shown.getCurrentResult().data?.[0]?.sessionId, 'asked')
  stopLeft()
  stop()
  stuck.resolve(page('left'))
  await new Promise((resolve) => setImmediate(resolve))
  client.clear()
})

test('chat, count and Inbox share one in-flight read with setup questions per team', async () => {
  const client = createQueryClient()

  list.mock.resetCalls()
  pages.push(Promise.resolve(page('a')), Promise.resolve(page('b')))
  const read = (team: string) => client.fetchQuery(inboxListingQuery(team))
  const results = await Promise.all([read('a'), read('a'), read('a'), read('b')])

  assert.deepEqual(
    results.map((rows) => rows[0]?.sessionId),
    ['a', 'a', 'a', 'b'],
  )
  assert.deepEqual(
    list.mock.calls.map(({ arguments: [team, options] }) => [team, options.includeOnboarding]),
    [
      ['a', true],
      ['b', true],
    ],
  )
  client.clear()
})

test('a listing that ends is the whole set', async () => {
  const client = createQueryClient()
  const shown = new QueryObserver(client, inboxListingQuery('done'))
  const stop = shown.subscribe(() => {})

  pages.push(Promise.resolve(page('only')))
  await shown.refetch()
  assert.equal(inboxListingTruncated(shown.getCurrentResult().data), false)
  stop()
  client.clear()
})

test('stopping at the page cap does not claim every waiting conversation was loaded', async () => {
  const client = createQueryClient()
  const shown = new QueryObserver(client, inboxListingQuery('capped'))
  const stop = shown.subscribe(() => {})

  for (let n = 0; n < 10; n++) {
    pages.push(
      Promise.resolve({
        conversations: [{ sessionId: `p${String(n)}` } as AgentConversation],
        nextCursor: `c${String(n)}`,
        hasMore: true,
      }),
    )
  }
  await shown.refetch()
  assert.equal(shown.getCurrentResult().data?.length, 10)
  assert.equal(inboxListingTruncated(shown.getCurrentResult().data), true)
  stop()
  client.clear()
})
