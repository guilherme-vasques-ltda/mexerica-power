import assert from 'node:assert/strict'
import { test } from 'node:test'

import { QueryObserver } from '@tanstack/react-query'

import type { TestContext } from 'node:test'

const { createQueryClient } = await import('../../lib/query/client.ts')
const { queryKeys } = await import('../../lib/query/keys.ts')
const { applyChange } = await import('../../components/channels/agentChanges.ts')

const window = { hidden: false }

Object.defineProperty(globalThis, 'document', { value: window })

const queryKey = queryKeys.agentSessions('t')
const settle = () => new Promise((resolve) => setImmediate(resolve))
const news = { teamId: 't', sessionId: 'a', listedRow: 'activity' } as const

/** The list on screen; each read waits to be landed, and `tick` moves the clock. */
async function shown(t: TestContext) {
  const client = createQueryClient()
  const reads: ((fail?: Error) => void)[] = []
  const queryFn = () =>
    new Promise<string[]>((resolve, reject) =>
      reads.push((fail) => (fail ? reject(fail) : resolve([]))),
    )
  const leave = new QueryObserver(client, { queryKey, queryFn, retry: false }).subscribe(() => {})

  reads[0]!()
  await settle()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(Math, 'random', () => 0.5)

  return {
    client,
    reads,
    leave,
    hear: () => applyChange(client, news),
    tick: async (ms: number) => {
      t.mock.timers.tick(ms)
      await settle()
    },
    land: async (fail?: Error) => {
      reads.at(-1)!(fail)
      await settle()
    },
  }
}

test('news reads the list at once, and a burst of it once', async (t) => {
  const list = await shown(t)

  for (let i = 0; i < 30; i++) list.hear()
  await list.tick(300)
  assert.equal(list.reads.length, 2)
  await list.land()
  await list.tick(60_000)
  assert.equal(list.reads.length, 2, 'nothing more to read')
  list.leave()
})

test('news without end is read one at a time, no closer than a poll', async (t) => {
  const list = await shown(t)

  list.hear()
  await list.tick(300)
  list.hear()
  await list.tick(10_000)
  assert.equal(list.reads.length, 2, 'the read under way has not landed')
  await list.land(new Error('fetch failed'))
  await list.tick(3_300)
  await list.tick(200)
  assert.equal(list.reads.length, 2)
  await list.tick(100)
  assert.equal(list.reads.length, 3, 'the news it missed, though it failed')
  list.leave()
})

test('a read already under way may predate the news, so another follows it', async (t) => {
  const list = await shown(t)

  void list.client.refetchQueries({ queryKey })
  list.hear()
  await list.tick(300)
  assert.equal(list.reads.length, 2)
  await list.land()
  assert.equal(list.reads.length, 3)
  list.leave()
})

test('a team no screen shows, or left meanwhile, is not read', async (t) => {
  const list = await shown(t)

  applyChange(list.client, { ...news, teamId: 'other' })
  list.hear()
  list.leave()
  await list.tick(5_000)
  assert.equal(list.reads.length, 1)
})

test('a hidden window reads less often, but hears lone news as soon', async (t) => {
  const list = await shown(t)

  window.hidden = true
  t.after(() => {
    window.hidden = false
  })
  list.hear()
  await list.tick(300)
  assert.equal(list.reads.length, 2)
  await list.land()
  list.hear()
  await list.tick(5_900)
  assert.equal(list.reads.length, 2)
  await list.tick(100)
  await list.tick(300)
  assert.equal(list.reads.length, 3)
  await list.land()
  list.leave()
})

test('the push going away has a resting list read at once, not at its next poll', async (t) => {
  const { client, reads, leave, tick } = await shown(t)

  applyChange(client, { teamId: 't', sessionId: null, connected: true })
  await tick(600)
  assert.equal(reads.length, 1)
  applyChange(client, { teamId: 't', sessionId: null, connected: false })
  await tick(600)
  assert.equal(reads.length, 2)
  leave()
  client.clear()
})
