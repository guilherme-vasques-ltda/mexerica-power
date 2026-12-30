// OpenCode 1.x's empty request goes on with the input its call's update brings.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

import { openCodeCallFirst } from '../image/mexerica/opencode-call-first.mjs'

const POST = { tool: 'channel_post' }
const READ = { tool: 'channel_read' }
const ask = (toolCallId, rawInput = {}, title = 'nuphos_tool') => ({
  id: 1,
  method: 'session/request_permission',
  params: { sessionId: 's1', toolCall: { toolCallId, title, rawInput } },
})
const update = (toolCallId, rawInput = POST, more = {}, sessionId = 's1') => ({
  method: 'session/update',
  params: {
    sessionId,
    update: {
      sessionUpdate: 'tool_call_update',
      toolCallId,
      title: 'nuphos_tool',
      status: 'in_progress',
      rawInput,
      ...more,
    },
  },
})

function relay(waitMs) {
  const sent = []

  return { sent, pass: openCodeCallFirst((message) => sent.push(message), waitMs) }
}

test('an empty request takes the input of its own call', () => {
  const { sent, pass } = relay()
  const others = [
    update('a', {}, { sessionUpdate: 'tool_call', status: 'pending' }),
    update('b', READ),
    update('a', READ, {}, 's2'),
  ]

  ;[others[0], ask('a'), others[1], others[2], update('a')].forEach(pass)
  assert.deepEqual(sent, [...others, update('a'), ask('a', POST)])
})

test('a request that says what it runs goes on at once', () => {
  const { sent, pass } = relay()

  pass(ask('a', POST))
  assert.deepEqual(sent, [ask('a', POST)])
})

test('an update that never comes leaves the request as it was, sent once', async () => {
  const { sent, pass } = relay(20)

  pass(ask('a'))
  assert.equal(sent.length, 0)
  await delay(60)
  assert.deepEqual(sent, [ask('a')])
  pass(update('a'))
  assert.deepEqual(sent, [ask('a'), update('a')])
})

test('a call asked about after its update goes on at once with its input', () => {
  const { sent, pass } = relay()

  ;[ask('a'), update('a'), update('b', READ), ask('b')].forEach(pass)
  assert.deepEqual(sent, [update('a'), ask('a', POST), update('b', READ), ask('b', READ)])
})

test('a request never takes the input of another call with the same id', async () => {
  const { sent, pass } = relay(20)
  const last = () => sent.at(-1).params.toolCall

  // Another tool still running.
  ;[update('a'), ask('a', {}, 'other_tool')].forEach(pass)
  await delay(60)
  assert.deepEqual(last(), ask('a', {}, 'other_tool').params.toolCall)
  // The same tool twice, running together.
  ;[update('b'), update('b', READ), ask('b')].forEach(pass)
  assert.deepEqual(last(), ask('b').params.toolCall)
  // The same tool twice, the second asked about while the first still runs.
  ;[ask('d'), update('d'), ask('d')].forEach(pass)
  assert.deepEqual(sent.at(-1), ask('d', POST))
  // What the first one still reports does not answer for the second.
  ;[update('d'), update('d', {})].forEach(pass)
  assert.equal(last(), undefined)
  pass(update('d', READ))
  assert.deepEqual(last(), ask('d').params.toolCall)
  ;[update('e'), ask('e'), ask('e')].forEach(pass)
  assert.deepEqual(sent.at(-1), ask('e', POST))
  await delay(60)
  assert.deepEqual(last(), ask('e').params.toolCall)
  // The first one ended.
  ;[update('c'), update('c', undefined, { status: 'completed' }), ask('c')].forEach(pass)
  pass(update('c', READ))
  assert.deepEqual(last(), ask('c', READ).params.toolCall)
})
