// OpenCode 1.x's empty request goes on with the input its call's update brings.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

import { openCodeCallFirst } from '../image/mexerica/opencode-call-first.mjs'

const INPUT = { tool: 'channel_post' }
const ask = (toolCallId, rawInput = {}, sessionId = 's1') => ({
  id: 1,
  method: 'session/request_permission',
  params: { sessionId, toolCall: { toolCallId, rawInput } },
})
const update = (toolCallId, sessionUpdate = 'tool_call_update', sessionId = 's1') => ({
  method: 'session/update',
  params: { sessionId, update: { sessionUpdate, toolCallId, rawInput: INPUT } },
})

function relay(waitMs) {
  const sent = []

  return { sent, pass: openCodeCallFirst((message) => sent.push(message), waitMs) }
}

test('an empty request takes the input of its own call', () => {
  const { sent, pass } = relay()
  const messages = [
    update('a', 'tool_call'),
    ask('a'),
    update('b'),
    update('a', undefined, 's2'),
    update('a'),
  ]

  messages.forEach(pass)
  assert.deepEqual(sent, [messages[0], messages[2], messages[3], messages[4], ask('a', INPUT)])
})

test('a request that says what it runs goes on at once', () => {
  const { sent, pass } = relay()

  pass(ask('a', INPUT))
  assert.deepEqual(sent, [ask('a', INPUT)])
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

test('each of two calls asked about together goes on after its own update', () => {
  const { sent, pass } = relay()

  ;[ask('a'), ask('b'), update('b'), update('a')].forEach(pass)
  assert.deepEqual(sent, [update('b'), ask('b', INPUT), update('a'), ask('a', INPUT)])
})
