import assert from 'node:assert/strict'
import { test } from 'node:test'

import { rememberDispatchedDraft } from '../../components/agent/panel/queuedAutoSend.ts'

import { canTakeBack, silentChat, silentMessage } from './rule.ts'

import type { Tab } from '../../components/agent/panel/model.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

const ask = (extra: object = {}) => ({
  id: 'u1',
  role: 'user',
  parts: [{ type: 'text', text: 'hi' }],
  ...extra,
})

const tab = (extra: object = {}): Tab =>
  ({
    sessionId: 'task',
    streaming: true,
    streamId: 'stream',
    messages: [ask()],
    runtimeState: {
      schemaVersion: 2,
      state: 'active',
      phase: 'working',
      actions: { cancel: true },
    },
    ...extra,
  }) as unknown as Tab

const inPhase = (phase: string, cancel = true) => ({
  runtimeState: { schemaVersion: 2, state: 'active', phase, actions: { cancel } },
})

rememberDispatchedDraft('stream', { id: 'u1', text: 'hi', filePaths: ['/Users/me/notes.txt'] })

test('only a phase with nothing from the AI yet is silent', () => {
  for (const phase of ['starting', 'working'])
    assert.equal(silentMessage(tab(inPhase(phase)))?.id, 'u1', phase)
  for (const phase of [
    'thinking',
    'responding',
    'plan',
    'running_tools',
    'retrying',
    'preparing',
    'loading',
    'configuring',
    'cancelling',
    'waiting_for_input',
    'provider_wait',
    'resume_pending',
    'resume_disconnected',
    'finishing',
    'failed',
  ])
    assert.equal(silentMessage(tab(inPhase(phase))), null, phase)
  // A runtime that reports no phase says nothing about the AI.
  assert.equal(silentMessage(tab({ runtimeState: undefined })), null)
})

test('anything the AI said or did ends the silence; bookkeeping does not', () => {
  const after = (parts: object[]) =>
    tab({ messages: [ask(), { id: 'a1', role: 'assistant', parts }] })

  assert.ok(silentMessage(after([])))
  assert.ok(silentMessage(after([{ type: 'memory-ingest' }])))
  for (const part of [
    { type: 'text', text: 'Hello' },
    { type: 'reasoning', text: 'Hm' },
    { type: 'dynamic-tool' },
    { type: 'file' },
  ])
    assert.equal(silentMessage(after([part])), null, part.type)
})

test('a queue, a usage limit, an automation or no question at all say nothing', () => {
  const queued = { queued: [{ id: 'q1', text: 'next', filePaths: [] }] }

  assert.equal(silentMessage(tab(queued)), null)
  assert.equal(silentMessage(tab({ queueHeld: {} })), null)
  assert.equal(silentMessage(tab({ activitySource: { origin: 'trigger' } })), null)
  assert.ok(silentMessage(tab({ activitySource: { origin: 'nuphos' } })))
  assert.equal(silentMessage(tab({ messages: [] })), null)
})

test('the message comes back only when all of it can', () => {
  const can = (extra: object = {}, message: object = {}) =>
    canTakeBack(tab({ messages: [ask(message)], ...extra }), ask(message) as never)

  assert.equal(can(), true)
  assert.equal(can({}, { metadata: { mentions: [{ id: 'p', displayName: 'Ana' }] } }), true)
  assert.equal(can({ readOnly: true }), false)
  assert.equal(can(inPhase('working', false)), false)
  assert.equal(can({}, { metadata: { replyTo: { authorName: 'Ana', text: 'x' } } }), false)
  assert.equal(can({}, { metadata: { modelHint: { model: 'm' } } }), false)
  // Already being taken back, or sent by another device or before a reload.
  assert.equal(can({ retracting: 'u1' }), false)
  assert.equal(can({ streamId: 'other' }), false)
  assert.equal(can({ queued: [{ id: 'q1', text: 'next', filePaths: [] }] }), false)
})

test('a chat is silent only while every Bot answering a person has shown nothing', () => {
  const at = (...phases: string[]) =>
    phases.map((phase) => ({ state: 'active', phase }) as RuntimeExecution)

  assert.equal(silentChat('a', true, at('working')), true)
  assert.equal(silentChat('a', true, at('starting', 'working')), true)
  // Nobody answering, or a Bot already posted after the person.
  assert.equal(silentChat('a', true, []), false)
  assert.equal(silentChat('a', false, at('working')), false)
  // A session still being prepared has its own words, and is no sign from the AI.
  assert.equal(silentChat('b', true, at('preparing')), false)
  assert.equal(silentChat('b', true, at('working')), true)
})

test('one sign of life from any Bot holds for the rest of that wait', () => {
  const at = (...phases: string[]) =>
    phases.map((phase) => ({ state: 'active', phase }) as RuntimeExecution)

  assert.equal(silentChat('c', true, at('working', 'thinking')), false)
  assert.equal(silentChat('c', true, at('working')), false)
  // The next post is a new wait.
  assert.equal(silentChat('d', true, at('working')), true)
})
