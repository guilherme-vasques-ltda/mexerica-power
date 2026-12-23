import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { followOwnRequests, sessionFolder, TerminalKeyGrants } from './grants.ts'

import type { SocketEvent, SocketLike } from '../../main/local-runtime/tunnel-streams.ts'

// What the server sends (apps/backend/src/mexerica/own-request/own-request.test.ts).
const mark = JSON.parse(
  readFileSync(
    new URL('../../../shared/mexerica/own-request.fixture.json', import.meta.url),
    'utf8',
  ),
) as Record<string, unknown>
const OWNER = 'user-1'
const folder = sessionFolder('sess_1')

function follow(account: () => string | null = () => OWNER, active = () => true) {
  const sent: string[] = []
  const heard: string[] = []
  const runtime: ((event: SocketEvent) => void)[] = []
  const closed: ((event: SocketEvent) => void)[] = []
  const inner: SocketLike = {
    readyState: 1,
    send: (data) => void sent.push(String(data)),
    close() {},
    addEventListener: (type, listener) => {
      if (type === 'message') runtime.push(listener)
      if (type === 'close') closed.push(listener)
    },
  }
  const grants = new TerminalKeyGrants()
  const socket = followOwnRequests(inner, grants, account, active)

  socket.addEventListener('message', (event: SocketEvent) => heard.push(String(event.data)))
  const say = (method: string, meta?: unknown, more = {}) =>
    socket.send(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 7,
        method,
        params: { sessionId: 'sess_1', ...more, ...(meta ? { _meta: meta } : {}) },
      }),
    )

  const answer = (frame: Record<string, unknown>) => {
    for (const listener of runtime) listener({ data: JSON.stringify({ jsonrpc: '2.0', ...frame }) })
  }
  const accept = (requestId = 7) => {
    answer({
      method: '_openab/session/prompt_accepted',
      params: { sessionId: 'sess_1', requestId },
    })
  }
  const close = () => {
    for (const listener of closed) listener({})
  }

  return { sent, heard, grants, socket, say, answer, accept, close }
}

test("the owner's prompt opens the key, and the next prompt decides again", async () => {
  const { accept, grants, say, sent } = follow()

  say('session/prompt', { ...mark, other: 1 })
  accept()
  assert.ok(await grants.may(folder))
  assert.deepEqual((JSON.parse(sent[0]!) as { params: unknown }).params, {
    sessionId: 'sess_1',
    _meta: { other: 1, 'ai.nuphos/acknowledgePrompt': true },
  })
  say('session/prompt', { other: 1 })
  assert.ok(!(await grants.may(folder)))
})

test('a prompt refused as busy does not pay for the turn that is running', async () => {
  const { answer, grants, say } = follow()

  say('session/prompt')
  say('session/prompt', mark)
  const request = grants.may(folder)

  answer({ id: 7, error: { code: -32001, message: 'Runtime session is busy' } })
  assert.equal(await request, false)
  assert.ok(!grants.has(folder))
})

test('a request waits for the prompt on its way, and a lost connection opens nothing', async () => {
  const { accept, close, grants, say } = follow()

  say('session/prompt', mark)
  const early = grants.may(folder)

  accept(8)
  accept()
  assert.equal(await early, true)
  say('session/prompt')
  say('session/prompt', mark)
  const lost = grants.may(folder)

  close()
  assert.equal(await lost, false)
})

test('a teammate in between takes the key back before it opens', async () => {
  const { accept, grants, say } = follow()

  say('session/prompt', mark)
  say('session/prompt')
  accept()
  assert.equal(await grants.may(folder), false)
})

test('no mark, a mark for someone else, a malformed one or no account keeps it closed', () => {
  for (const meta of [
    undefined,
    { 'ai.mexerica/ownRequest': { v: 1, owner: 'user-2' } },
    { 'ai.mexerica/ownRequest': { v: 2, owner: OWNER } },
    { 'ai.mexerica/ownRequest': true },
  ]) {
    const { grants, say, sent } = follow()

    say('session/prompt', meta)
    assert.ok(!grants.has(folder))
    assert.doesNotMatch(sent[0]!, /ownRequest/u)
  }
  const { grants, say } = follow(() => null)

  say('session/prompt', mark)
  assert.ok(!grants.has(folder))
})

test('an agent on its own sign-in opens nothing, and still never reads the mark', () => {
  const { grants, say, sent } = follow(undefined, () => false)

  say('session/prompt', mark)
  assert.ok(!grants.has(folder))
  assert.doesNotMatch(sent[0]!, /ownRequest/u)
  say('_openab/session/steer')
  assert.equal(sent.length, 2)
})

test('text of another author does not enter a turn that spends the key', async () => {
  const { heard, say, sent } = follow()

  say('session/prompt', mark)
  say('_openab/session/steer', mark)
  assert.equal(sent.length, 2)
  say('_openab/session/steer')
  await Promise.resolve()
  assert.equal(sent.length, 2)
  assert.deepEqual(JSON.parse(heard[0]!), {
    jsonrpc: '2.0',
    id: 7,
    result: { outcome: 'promptRequired', reason: 'anotherAuthor', preDeliveryRefusal: true },
  })
  // A notice of the product itself, which nobody wrote, still arrives.
  say('_openab/session/steer', undefined, { quiet: true })
  assert.equal(sent.length, 3)
})

test('a turn that does not spend the key takes every steer', () => {
  const { say, sent } = follow()

  say('session/prompt')
  say('_openab/session/steer')
  assert.equal(sent.length, 2)
})

test('other frames pass as they came', () => {
  const { socket, sent } = follow()
  const frame = '{"id":1, "method":"session/new","params":{"cwd":"/"}}'

  socket.send(frame)
  socket.send('not json session params')
  assert.deepEqual(sent, [frame, 'not json session params'])
})
