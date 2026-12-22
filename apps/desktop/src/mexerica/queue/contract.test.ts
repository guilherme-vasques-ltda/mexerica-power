import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'

import { routeSend } from '../../components/agent/panel/sendRouting.ts'

import { NO_QUEUE_CAPABILITIES, parseQueueCapabilities } from './contract.ts'
import { queuesFirst, rememberQueueCapabilities } from './queue-first.ts'

import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

const running = {
  state: 'active',
  schemaVersion: 2,
  actions: { send: true, cancel: true, steer: true },
} as RuntimeExecution

afterEach(() => rememberQueueCapabilities(NO_QUEUE_CAPABILITIES))

test('an old server announces nothing, so every part stays off', () => {
  for (const body of [undefined, null, {}, [], 'x', { queueFirst: 'true' }, { queuePause: true }])
    assert.deepEqual(parseQueueCapabilities(body), NO_QUEUE_CAPABILITIES)
})

test('each part is on only when the server says true', () => {
  assert.deepEqual(
    parseQueueCapabilities({
      queueFirst: true,
      queueReorder: true,
      queueEdit: true,
      later: true,
    }),
    { queueFirst: true, reorder: true, computerWait: false },
  )
})

test('messages kept offline need a server that takes each once and resumes files', () => {
  const offer = { version: 1, resumeUploads: true }

  assert.equal(parseQueueCapabilities({ offlineSend: offer }).offlineSend, true)
  for (const offlineSend of [true, {}, { version: 1 }, { ...offer, version: 2 }, null])
    assert.equal('offlineSend' in parseQueueCapabilities({ offlineSend }), false)
})

test('a held send for an offline computer is offered only when the server announces version 3', () => {
  const v2 = { version: 2, maxWaitSeconds: 86_400, cancel: true, prepareDraft: true }
  const v3 = {
    ...v2,
    version: 3,
    firstMessage: true,
    attachments: true,
    promote: true,
    offer: true,
  }

  assert.equal(parseQueueCapabilities({ computerWait: v3 }).computerWait, true)
  for (const computerWait of [true, { version: 1 }, { version: '1' }, null, [], v2])
    assert.equal(parseQueueCapabilities({ computerWait }).computerWait, false)
})

test('a send during a turn steers as before, and waits for the turn once the server queues first', () => {
  assert.deepEqual(routeSend(running, undefined, undefined), { steer: true })
  rememberQueueCapabilities(parseQueueCapabilities({ queueFirst: true }))
  assert.equal(queuesFirst(), true)
  assert.deepEqual(routeSend(running, undefined, undefined), { steer: false })
})
