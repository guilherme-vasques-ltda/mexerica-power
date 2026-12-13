import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { chatTools } from './chat-tools.ts'
import { checkedTools } from './policy.ts'

const env = { NUPHOS_TEAM_ID: 'team', NUPHOS_SESSION_ID: 'bot' }
const server = 'https://example.invalid'
const supplied = randomUUID()
const channelId = randomUUID()
const tools = chatTools(server, env, () => supplied)
const signal = new AbortController().signal
const declined = 'Action declined. Check the request or choose another available action.'

test('tool names, inputs and destination are fixed independently of the model', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => {
    throw new Error('Unexpected request')
  })

  const [read, post, ask, update] = tools

  assert.ok(read && post && ask && update)
  assert.throws(() => checkedTools([...tools, read]))
  assert.throws(() => checkedTools([{ ...read, name: 'list_projects' }, ...tools]))
  assert.throws(() => checkedTools([{ ...read, name: 'terminal' }]))
  assert.throws(() => chatTools(server, { ...env, NUPHOS_TEAM_ID: '../team' }, () => supplied))
  assert.throws(() => chatTools(server.replace('https', 'http'), env, () => supplied))
  for (const invalid of [null, [], 1, { channelId: 'room' }, { channelId, before: 1 }])
    assert.equal(await read.run(invalid, signal), declined)
  assert.equal(await post.run({ channelId, text: 'x'.repeat(20001) }, signal), declined)
  assert.equal(await post.run({ channelId, text: 'reply', files: [] }, signal), declined)
  assert.equal(
    await ask.run({ title: 'q', body: 'b', options: ['a'], category: 'credentials' }, signal),
    declined,
  )
  assert.equal(await update.run({ instructions: 'x'.repeat(501) }, signal), declined)
  assert.equal(fetch.mock.callCount(), 0)
})

const rpc = (content: unknown[], isError = false) => ({
  jsonrpc: '2.0',
  id: 1,
  result: { content, isError },
})

test('a valid refusal contains no details and a corrected request can complete', async (t) => {
  const [read] = tools
  const replies = [
    rpc([{ type: 'text', text: 'private details' }], true),
    rpc([{ type: 'text', text: 'accepted' }]),
  ]

  assert.ok(read)
  t.mock.method(globalThis, 'fetch', async () => Response.json(replies.shift()))
  assert.equal(await read.run({ channelId }, signal), declined)
  assert.equal(await read.run({ channelId }, signal), 'accepted')
})

test('cancellation, context loss and transport failure still abort the turn', async (t) => {
  const [read] = tools
  const [stale] = chatTools(server, env, () => {
    throw new Error('Context lost')
  })

  assert.ok(read && stale)
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 403 }))
  await assert.rejects(read.run(null, AbortSignal.abort()), { name: 'AbortError' })
  await assert.rejects(stale.run(null, signal), /Context lost/)
  await assert.rejects(read.run({ channelId }, signal), /Connect/)
})

test('tool calls refuse non-text content, malformed replies and reflected credentials', async (t) => {
  const replies = [
    rpc([{ type: 'text', text: supplied }]),
    rpc([{ type: 'text', text: supplied }], true),
    rpc([{ type: 'image', data: 'placeholder' }], true),
    rpc([], true),
    {
      jsonrpc: '2.0',
      id: 1,
      result: { content: [{ type: 'text', text: 'internal' }], isError: 'true' },
    },
    rpc([{ type: 'image', data: 'placeholder' }]),
    { ...rpc([{ type: 'text', text: 'ok' }]), id: 2 },
    { jsonrpc: '2.0', id: 1, error: { message: 'denied' } },
  ]
  const [read] = tools

  assert.ok(read)
  const { run } = read

  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    assert.equal(init.redirect, 'error')

    return Response.json(replies.shift())
  })
  const count = replies.length

  for (let i = 0; i < count; i++) await assert.rejects(run({ channelId }, signal), /Connect/)
  assert.equal(replies.length, 0)
})
