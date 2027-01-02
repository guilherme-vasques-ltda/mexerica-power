// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { rememberQueueCapabilities } from '../../../mexerica/queue/queue-first.ts'

import { canQueuePastApproval, routeSend } from './sendRouting.ts'

import type { RuntimeExecution } from '../../../lib/runtimeExecution.ts'

// A turn is running and takes steers; an idle agent takes replies.
const running = {
  state: 'active',
  schemaVersion: 2,
  actions: { send: true, cancel: true, steer: true },
} as RuntimeExecution
const idle = {
  state: 'idle',
  schemaVersion: 2,
  actions: { send: true, cancel: false, steer: false, reply: true },
} as RuntimeExecution

test("a card's answer names its question", () => {
  assert.deepEqual(routeSend(idle, undefined, 'q1'), { steer: false, decisionReplyTo: 'q1' })
})

test('a send without a question id answers nothing, so plan Reject and Request changes stay plain', () => {
  assert.deepEqual(routeSend(idle, undefined, undefined), { steer: false })
})

test('a send with a turn kind never answers a question, even if one is set', () => {
  assert.deepEqual(routeSend(idle, 'plan-approval', 'q1'), { steer: false })
})

test("a card's answer waits behind the running turn with its question, never steers", () => {
  assert.deepEqual(routeSend(running, undefined, 'q1'), { steer: false, decisionReplyTo: 'q1' })
  // With no question to answer, it steers like any other send.
  assert.deepEqual(routeSend(running, undefined, undefined), { steer: true })
  // A turn kind still goes out as its own turn, as before.
  assert.deepEqual(routeSend(running, 'plan-approval', 'q1'), { steer: false })
})

test('explicit queue bypasses steering and preserves reply identity', () => {
  assert.deepEqual(routeSend(running, undefined, undefined, 'queue'), { steer: false })
  assert.deepEqual(routeSend(running, undefined, 'q1', 'queue'), {
    steer: false,
    decisionReplyTo: 'q1',
  })
  assert.deepEqual(routeSend(idle, undefined, undefined, 'queue'), { steer: false })
})

test('explicit steer bypasses queueFirst when running and does not steer when idle or answering a card', () => {
  rememberQueueCapabilities({ version: 2, queueFirst: true, computerWait: false })
  try {
    assert.deepEqual(routeSend(running, undefined, undefined), { steer: false })
    assert.deepEqual(routeSend(running, undefined, undefined, 'steer'), { steer: true })
    assert.deepEqual(routeSend(running, undefined, 'q1', 'steer'), {
      steer: false,
      decisionReplyTo: 'q1',
    })
    assert.deepEqual(routeSend(running, 'plan-approval', undefined, 'steer'), { steer: false })
    assert.deepEqual(routeSend(idle, undefined, undefined, 'steer'), { steer: false })
  } finally {
    rememberQueueCapabilities({
      version: 0,
      queueFirst: false,
      reorder: false,
      computerWait: false,
    })
  }
})

test('an updated server lets a message queue while a protected approval waits', () => {
  const waiting = {
    waitId: 'wait-1',
    toolCallId: 'tool-1',
    toolName: 'Send',
    askedAt: '',
    status: 'waiting' as const,
    canAnswer: true,
    chatClosable: false,
  }

  assert.equal(canQueuePastApproval([waiting]), false)
  assert.equal(canQueuePastApproval([{ ...waiting, chatClosable: true }]), true)
  assert.equal(canQueuePastApproval([{ ...waiting, canQueueMessage: true }]), true)
  assert.equal(
    canQueuePastApproval([{ ...waiting, canQueueMessage: true, canAnswer: false }]),
    false,
  )
})
