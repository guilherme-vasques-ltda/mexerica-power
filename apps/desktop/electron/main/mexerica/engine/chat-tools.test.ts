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
  await assert.rejects(read.run({ channelId: 'room' }, signal))
  await assert.rejects(post.run({ channelId, text: 'x'.repeat(20001) }, signal))
  await assert.rejects(read.run({ channelId, before: 1 }, signal))
  await assert.rejects(post.run({ channelId, text: 'reply', files: [] }, signal))
  await assert.rejects(
    ask.run({ title: 'q', body: 'b', options: ['a'], category: 'credentials' }, signal),
  )
  await assert.rejects(update.run({ instructions: 'x'.repeat(501) }, signal))
  assert.equal(fetch.mock.callCount(), 0)
})

const rpc = (content: unknown[], isError = false) => ({
  jsonrpc: '2.0',
  id: 1,
  result: { content, isError },
})

test('tool calls refuse non-text content, error details and reflected credentials', async (t) => {
  const replies = [
    rpc([{ type: 'text', text: supplied }]),
    rpc([{ type: 'text', text: 'details' }], true),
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
