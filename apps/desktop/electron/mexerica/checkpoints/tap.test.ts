import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { TURN_META } from '../../../shared/mexerica/turn-undo.ts'

import { tapSocket, TurnTracker } from './tap.ts'

import type { SocketEvent, SocketLike } from '../../main/local-runtime/tunnel-streams.ts'
import type { BeginResult } from './engine.ts'
import type { Folder, TurnFlag, TurnInfo } from './types.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const fixture = JSON.parse(
  readFileSync(path.join(here, '../../../shared/mexerica/turn-undo.fixture.json'), 'utf8'),
) as Record<string, unknown>
const limits = { holdMs: 40, looseMs: 400, looseCheckMs: 10 }
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
const begun: BeginResult = { index: {}, partial: false, incomplete: false, at: 1 }

function fakeSocket() {
  const sent: string[] = []
  const listeners: Record<string, ((event: SocketEvent) => void)[]> = {}
  const socket: SocketLike & { readyState: number } = {
    readyState: 1,
    send: (data) => void sent.push(String(data)),
    close() {
      this.readyState = 3
    },
    addEventListener: (type, listener) => {
      listeners[type] = [...(listeners[type] ?? []), listener]
    },
  }
  const emit = (type: string, event: SocketEvent = {}) => {
    for (const listener of listeners[type] ?? []) listener(event)
  }

  return { socket, sent, emit }
}

function setup(overrides: { owner?: string; begin?: () => Promise<BeginResult | null> } = {}) {
  const calls = {
    begin: [] as AbortSignal[],
    end: [] as { turn: TurnInfo; flags: TurnFlag[] }[],
  }
  const folder: Folder = { root: '/work/project', identity: 'i', vault: '/vault/x' }
  const tracker = new TurnTracker({
    owner: () => overrides.owner ?? 'user-1',
    accept: (_owner, dir) =>
      Promise.resolve(dir.startsWith('/work') ? { ...folder, root: dir } : null),
    begin: (_folder, signal) => {
      calls.begin.push(signal)

      return overrides.begin ? overrides.begin() : Promise.resolve(begun)
    },
    end: (_folder, _begun, turn, flags) => {
      calls.end.push({ turn, flags })

      return Promise.resolve()
    },
    limits,
  })

  return { tracker, calls }
}

const prompt = (
  id: number,
  extra: Record<string, unknown> = fixture,
  dir = '/work/project',
  sessionId = 's1',
) =>
  JSON.stringify({
    jsonrpc: '2.0',
    id,
    method: 'session/prompt',
    params: {
      sessionId,
      prompt: [{ type: 'text', text: 'hi' }],
      _meta: { ...extra, 'dev.openab/sessionMeta': { 'dev.openab/workingDir': dir } },
    },
  })
const settle = (tracker: TurnTracker) => Promise.all(tracker.settling)

test('the server and the app read the same round key (contract)', () => {
  assert.ok(Object.hasOwn(fixture, TURN_META))
})

test('a named prompt waits for its copies, goes without the key and ends at its reply', async () => {
  const { tracker, calls } = setup()
  const { socket, sent, emit } = fakeSocket()
  const tapped = tapSocket(socket, tracker, () => Promise.resolve(undefined))

  tapped.send(prompt(7))
  await tick()
  assert.equal(sent.length, 1)
  const frame = JSON.parse(sent[0] ?? '{}') as { params: { _meta: Record<string, unknown> } }

  assert.equal(Object.hasOwn(frame.params._meta, TURN_META), false)
  assert.ok(frame.params._meta['dev.openab/sessionMeta'])
  assert.equal(calls.begin[0]?.aborted, true)
  assert.equal(tracker.active(), true)
  emit('message', { data: JSON.stringify({ jsonrpc: '2.0', id: 8, result: {} }) })
  emit('message', {
    data: JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: {} }),
  })
  assert.equal(tracker.active(), true)
  emit('message', {
    data: JSON.stringify({ jsonrpc: '2.0', id: 7, result: { stopReason: 'end_turn' } }),
  })
  await settle(tracker)
  assert.equal(tracker.active(), false)
  assert.deepEqual(calls.end, [
    { turn: { teamId: 'team-1', sessionId: 'conversation-1', turnKey: 'request-1' }, flags: [] },
  ])
})

test('another account, a bad key or a folder that is not accepted keep nothing but still strip the key', async () => {
  for (const [owner, extra, dir] of [
    ['someone-else', fixture, '/work/project'],
    ['user-1', { [TURN_META]: { ...(fixture[TURN_META] as object), extra: 1 } }, '/work/project'],
    ['user-1', fixture, '/elsewhere'],
  ] as const) {
    const { tracker, calls } = setup({ owner })
    const { socket, sent, emit } = fakeSocket()
    const tapped = tapSocket(socket, tracker, () => Promise.resolve(undefined))

    tapped.send(prompt(1, extra, dir))
    await tick()
    assert.equal(sent.length, 1)
    assert.equal(sent[0]?.includes(TURN_META), false)
    emit('message', { data: JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }) })
    await settle(tracker)
    assert.equal(calls.end.length, 0)
  }
})

test('a prompt never waits more than the hold, and copying stops when it goes', async () => {
  const { tracker, calls } = setup({ begin: () => new Promise(() => {}) })
  const { socket, sent } = fakeSocket()
  const tapped = tapSocket(socket, tracker, () => Promise.resolve(undefined))

  tapped.send(prompt(1))
  await tick(5)
  assert.equal(sent.length, 0)
  assert.equal(calls.begin[0]?.aborted, false)
  await tick(limits.holdMs + 20)
  assert.equal(sent.length, 1)
  assert.equal(calls.begin[0]?.aborted, true)
})

test('any other frame lets a held prompt go first, in order', async () => {
  const { tracker } = setup({ begin: () => new Promise(() => {}) })
  const { socket, sent } = fakeSocket()
  const tapped = tapSocket(socket, tracker, () => Promise.resolve(undefined))

  tapped.send(prompt(1))
  tapped.send('{"jsonrpc":"2.0","method":"session/cancel","params":{"sessionId":"s1"}}')
  assert.equal(sent.length, 2)
  assert.ok(sent[0]?.includes('session/prompt'))
  assert.ok(sent[1]?.includes('session/cancel'))
})

test('a stream closed with no reply does not end the round until openab says it stopped', async () => {
  const { tracker, calls } = setup()
  const { socket, emit } = fakeSocket()
  let running: boolean | undefined = true
  const tapped = tapSocket(socket, tracker, () => Promise.resolve(running))

  tapped.send(prompt(1))
  await tick()
  emit('close', { code: 1006 })
  await tick(40)
  assert.equal(tracker.active(), true)
  assert.equal(calls.end.length, 0)
  running = false
  await tick(40)
  await settle(tracker)
  assert.equal(tracker.active(), false)
  assert.deepEqual(calls.end[0]?.flags, ['loose'])
})

test('a loose round ends at the next prompt of its session, or after the longest a round takes', async () => {
  const first = setup()
  const a = fakeSocket()

  tapSocket(a.socket, first.tracker, () => Promise.resolve(undefined)).send(prompt(1))
  await tick()
  a.emit('close')
  const b = fakeSocket()

  tapSocket(b.socket, first.tracker, () => Promise.resolve(undefined)).send(
    '{"jsonrpc":"2.0","id":2,"method":"session/prompt","params":{"sessionId":"s1","prompt":[]}}',
  )
  await settle(first.tracker)
  assert.equal(first.calls.end.length, 1)
  const second = setup()
  const c = fakeSocket()

  tapSocket(c.socket, second.tracker, () => Promise.resolve(undefined)).send(prompt(1))
  await tick()
  c.emit('close')
  await tick(limits.looseMs + 50)
  await settle(second.tracker)
  assert.equal(second.calls.end.length, 1)
})

test('two rounds on the same folder are both marked overlapped', async () => {
  const { tracker, calls } = setup()
  const a = fakeSocket()
  const b = fakeSocket()

  tapSocket(a.socket, tracker, () => Promise.resolve(undefined)).send(prompt(1))
  await tick()
  tapSocket(b.socket, tracker, () => Promise.resolve(undefined)).send(
    prompt(1, fixture, '/work/project/sub', 's2'),
  )
  await tick()
  a.emit('message', { data: '{"jsonrpc":"2.0","id":1,"result":{}}' })
  b.emit('message', { data: '{"jsonrpc":"2.0","id":1,"result":{}}' })
  await settle(tracker)
  assert.deepEqual(
    calls.end.map((call) => call.flags),
    [['overlapped'], ['overlapped']],
  )
})

test('a sign-out ends every round without keeping anything', async () => {
  const { tracker, calls } = setup()
  const { socket } = fakeSocket()

  tapSocket(socket, tracker, () => Promise.resolve(undefined)).send(prompt(1))
  await tick()
  tracker.cancelAll()
  await settle(tracker)
  assert.equal(tracker.active(), false)
  assert.equal(calls.end.length, 0)
})

test('frames that are not text or not a round pass untouched', () => {
  const { tracker } = setup()
  const { socket, sent } = fakeSocket()
  const tapped = tapSocket(socket, tracker, () => Promise.resolve(undefined))
  const plain = '{"jsonrpc":"2.0","id":3,"method":"session/new","params":{}}'

  tapped.send(plain)
  tapped.send(new Uint8Array([1, 2]))
  assert.equal(sent[0], plain)
  assert.equal(sent.length, 2)
})
