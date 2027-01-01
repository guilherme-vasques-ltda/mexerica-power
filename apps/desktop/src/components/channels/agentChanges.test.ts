// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { QueryObserver } from '@tanstack/react-query'

import { followPace } from '../../mexerica/chat-relist/listPace.ts'

import { applyChange, pushed } from './agentChanges.ts'

const { createQueryClient } = await import('../../lib/query/client.ts')
const { queryKeys } = await import('../../lib/query/keys.ts')
const settle = () => new Promise((resolve) => setImmediate(resolve))

test('a change reads that chat again; a reconnect reads every chat of the team again', async () => {
  const client = createQueryClient()
  const keys = [
    queryKeys.channel('t', 'a'),
    queryKeys.channel('t', 'b'),
    queryKeys.channel('u', 'a'),
  ]

  for (const key of keys) client.setQueryData(key, { revision: 'r' })
  const stale = () => keys.map((key) => client.getQueryState(key)?.isInvalidated === true)

  applyChange(client, { teamId: 't', sessionId: 'a' })
  assert.deepEqual(stale(), [true, false, false], 'only the chat that changed')
  applyChange(client, { teamId: 't', sessionId: null })
  assert.deepEqual(stale(), [true, true, false], 'every chat of that team, no other')
  client.clear()
})

test('changes closer together than a read takes do not cancel it, so the chat keeps up', async () => {
  const client = createQueryClient()
  const queryKey = queryKeys.channel('t', 'busy')
  const reads: { behind: boolean; land: (revision: string) => void }[] = []
  const queryFn = () =>
    new Promise<{ revision: string }>((resolve) =>
      reads.push({
        behind: client.getQueryData<{ revision: string }>(queryKey)?.revision === '',
        land: (revision) => resolve({ revision }),
      }),
    )
  const shown = new QueryObserver(client, { queryKey, queryFn, retry: false })
  const leave = shown.subscribe(() => {})

  reads[0].land('r0')
  await settle()
  for (let post = 0; post < 5; post++) applyChange(client, { teamId: 't', sessionId: 'busy' })
  assert.equal(reads.length, 2, 'five posts during one read ask for it once')
  reads[1].land('r3')
  await settle()
  assert.equal(reads.length, 3, 'then once more, for the posts that read missed')
  assert.equal(reads[2].behind, true, 'all of it at once, without a probe first')
  reads[2].land('r5')
  await settle()
  assert.equal(shown.getCurrentResult().data?.revision, 'r5')
  assert.equal(reads.length, 3)
  leave()
  client.clear()
})

test('the push coming or going replaces a read under way, which may be on a dead connection', async () => {
  const client = createQueryClient()
  const queryKey = queryKeys.channel('drop', 'a')
  let reads = 0
  const shown = new QueryObserver(client, {
    queryKey,
    queryFn: () => (++reads === 1 ? { revision: 'r' } : new Promise(() => {})),
  })
  const leave = shown.subscribe(() => {})

  await settle()
  applyChange(client, { teamId: 'drop', sessionId: 'a' })
  applyChange(client, { teamId: 'drop', sessionId: 'a' })
  assert.equal(reads, 2, 'joined')
  applyChange(client, { teamId: 'drop', sessionId: null, connected: true })
  assert.equal(reads, 3)
  applyChange(client, { teamId: 'drop', sessionId: null, connected: false })
  assert.equal(reads, 4)
  leave()
  client.clear()
})

test("a Bot's change reads every chat it is a member of again", () => {
  const client = createQueryClient()
  const withBot = queryKeys.channel('t', 'with-bot')
  const without = queryKeys.channel('t', 'without')

  client.setQueryData(withBot, { revision: 'r', agents: [{ sessionId: 'bot' }] })
  client.setQueryData(without, { revision: 'r', agents: [{ sessionId: 'other' }] })
  applyChange(client, { teamId: 't', sessionId: 'bot' })
  assert.equal(client.getQueryState(withBot)?.isInvalidated, true, 'its name and face show there')
  assert.equal(client.getQueryState(without)?.isInvalidated, false)
  client.clear()
})

test('a change reads again the objects posts name that live in that conversation, or are it', () => {
  const client = createQueryClient()
  const inside = queryKeys.entityRef('t', 'todo', 'n1')
  const itself = queryKeys.entityRef('t', 'thread', 'a')
  const elsewhere = queryKeys.entityRef('t', 'todo', 'n2')

  client.setQueryData(inside, { accessible: true, target: { sessionId: 'a' } })
  client.setQueryData(itself, { accessible: true, target: { sessionId: 'a' } })
  client.setQueryData(elsewhere, { accessible: true, target: { sessionId: 'b' } })
  applyChange(client, { teamId: 't', sessionId: 'a' })
  assert.deepEqual(
    [inside, itself, elsewhere].map((key) => client.getQueryState(key)?.isInvalidated),
    [true, true, false],
  )
  client.clear()
})

test('being told again that the push is up reads nothing again', () => {
  const client = createQueryClient()
  const key = queryKeys.channel('again', 'a')

  applyChange(client, { teamId: 'again', sessionId: null, connected: true })
  client.setQueryData(key, { revision: 'r' })
  applyChange(client, { teamId: 'again', sessionId: null, connected: true })
  assert.equal(client.getQueryState(key)?.isInvalidated, false, 'a view that asks to follow later')
  applyChange(client, { teamId: 'again', sessionId: null, connected: false })
  assert.equal(client.getQueryState(key)?.isInvalidated, true, 'going down reads it again')
  client.clear()
})

test('a team polls until its stream is up, and again while it is down', () => {
  const client = createQueryClient()

  assert.equal(
    pushed('down'),
    false,
    'before the first connect (an error, a blocked stream, an old backend)',
  )
  applyChange(client, { teamId: 'down', sessionId: null, connected: true })
  assert.equal(pushed('down'), true, 'up: no poll')
  applyChange(client, { teamId: 'down', sessionId: 'a' })
  assert.equal(pushed('down'), true, 'a change keeps it up')
  applyChange(client, { teamId: 'down', sessionId: null, connected: false })
  assert.equal(pushed('down'), false, 'down: polls again')
  assert.equal(pushed('never'), false, 'a team whose stream never came up polls')
  client.clear()
})

test('a photo change refreshes even an old sidebar row, without relisting on every post', () => {
  const client = createQueryClient()
  const key = queryKeys.agentSessions('t')

  client.setQueryData(key, [])
  applyChange(client, { teamId: 't', sessionId: 'old-chat' })
  assert.equal(client.getQueryState(key)?.isInvalidated, false)
  applyChange(client, { teamId: 't', sessionId: 'old-chat', groupPhotoChanged: true })
  assert.equal(client.getQueryState(key)?.isInvalidated, true)
  client.clear()
})

test('the first change after a rest reads what waits on the viewer again', async () => {
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { hidden: false } })
  const client = createQueryClient()
  const reads: string[] = []
  const leave = [queryKeys.inbox('rest'), queryKeys.channelMentions('rest')].map((queryKey) =>
    new QueryObserver(client, {
      queryKey,
      queryFn: () => reads.push(String(queryKey.at(-1))),
    }).subscribe(() => {}),
  )
  const soon = () => new Promise((resolve) => setTimeout(resolve, 700))

  await settle()
  applyChange(client, { teamId: 'rest', sessionId: null, connected: true })
  followPace('rest', Date.now() - 60_000)
  reads.length = 0
  applyChange(client, { teamId: 'rest', sessionId: 'a' })
  await soon()
  assert.deepEqual(reads.sort(), ['channel-mentions', 'inbox'])
  for (const stop of leave) stop()
  client.clear()
  Reflect.deleteProperty(globalThis, 'document')
})

test('an Agent the server moved elsewhere shows where it runs now', () => {
  const client = createQueryClient()
  const offer = ['user', 'engine-move', 't', 'bot', 'pi']
  const events: string[] = []
  const before = globalThis.window

  client.setQueryData(offer, { to: 'engine' })
  client.setQueryData(queryKeys.agentSessions('t'), [])
  globalThis.window = {
    dispatchEvent: (event: Event) => events.push(event.type) > 0,
  } as unknown as typeof window
  try {
    applyChange(client, { teamId: 't', sessionId: 'bot', runtimeMoved: true })
  } finally {
    globalThis.window = before
  }
  assert.deepEqual(events, ['nuphos:conversation-runtime-moved'])
  assert.equal(client.getQueryState(offer)?.isInvalidated, true)
  assert.equal(client.getQueryState(queryKeys.agentSessions('t'))?.isInvalidated, true)
  client.clear()
})

test('an Agent moved while the stream was down shows where it runs once it is back', () => {
  const client = createQueryClient()
  const offer = ['user', 'engine-move', 'back', 'bot', 'pi']
  const events: string[] = []
  const before = globalThis.window

  globalThis.window = {
    dispatchEvent: (event: Event) => events.push(event.type) > 0,
  } as unknown as typeof window
  try {
    applyChange(client, { teamId: 'back', sessionId: null, connected: true })
    assert.deepEqual(events, [], 'nothing was missed before the first connect')
    client.setQueryData(offer, { to: 'engine' })
    applyChange(client, { teamId: 'back', sessionId: null, connected: false })
    applyChange(client, { teamId: 'back', sessionId: null, connected: true })
  } finally {
    globalThis.window = before
  }
  assert.deepEqual(events, ['nuphos:conversation-runtime-moved'])
  assert.equal(client.getQueryState(offer)?.isInvalidated, true)
  client.clear()
})
