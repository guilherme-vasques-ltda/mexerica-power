import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { chatTipContext, taskIsWaiting, taskTipContext } from './context'

import type { AgentPersistedMessage } from '../../api'
import type { Tab } from '../../components/agent/panel/model'
import type { RuntimeExecution } from '../../lib/runtimeExecution'

const post = (id: string, type: 'user' | 'agent') =>
  ({
    id,
    metadata: {
      version: 1,
      source: type === 'user' ? 'nuphos' : 'agent.thread',
      sender: { type, id: type, displayName: type },
      sentAt: '2026-12-22T12:00:00Z',
    },
  }) as unknown as AgentPersistedMessage

test('a Bot chat waits for the answer to the last post a person wrote', () => {
  const messages = [post('m1', 'user'), post('m2', 'agent')]
  const context = chatTipContext('chat', messages, true)

  assert.equal(context.turnKey, 'chat:m1')
  assert.ok(context.available.includes('reply'))
  assert.ok(context.available.includes('quote'))
  // Nothing in a Bot chat has Task actions, and a read-only chat cannot answer a post.
  for (const id of ['copy', 'rewind', 'undo', 'activity'] as const)
    assert.ok(!context.available.includes(id))
  assert.ok(!chatTipContext('chat', messages, false).available.includes('reply'))
  assert.ok(!chatTipContext('chat', [], true).available.includes('quote'))
})

const tab = (extra: Partial<Tab> = {}) =>
  ({
    sessionId: 'task',
    messages: [
      { id: 'u1', role: 'user', parts: [] },
      { id: 'a1', role: 'assistant', parts: [] },
      { id: 'u2', role: 'user', parts: [] },
    ],
    runtimeState: { state: 'active', phase: 'running' },
    ...extra,
  }) as unknown as Tab

test('a Task offers only what it can do', () => {
  const first = taskTipContext(tab({ messages: [] }), false)

  for (const id of ['quote', 'rewind', 'undo', 'reply'] as const)
    assert.ok(!first.available.includes(id))
  const full = taskTipContext(tab({ canRewind: true }), true)

  assert.equal(full.turnKey, 'task:u2')
  for (const id of ['copy', 'quote', 'rewind', 'undo', 'activity'] as const)
    assert.ok(full.available.includes(id))
  const readOnly = taskTipContext(tab({ canRewind: true, readOnly: true }), true)

  for (const id of ['quote', 'rewind', 'undo'] as const) assert.ok(!readOnly.available.includes(id))
})

test('a Task is not waiting when it asks for the person, failed or ended', () => {
  const waiting = (extra: Partial<Tab>, label: string | null = 'Thinking…') =>
    taskIsWaiting(tab(extra), label, false)
  const active = (extra: Partial<RuntimeExecution>) => ({
    runtimeState: { state: 'active', ...extra } as RuntimeExecution,
  })

  assert.equal(waiting({}), true)
  assert.equal(taskIsWaiting(tab({ runtimeState: undefined }), 'Sending…', true), true)
  assert.equal(waiting({}, null), false)
  assert.equal(waiting({ error: 'boom' }), false)
  assert.equal(waiting({ agentSetupRequired: true }), false)
  assert.equal(waiting({ phase: 'stopping' }), false)
  // True for the whole turn while the runtime runs the prompt.
  assert.equal(waiting(active({ requestPending: true })), true)
  assert.equal(
    waiting(active({ requests: [{ waitId: 'w', kind: 'agent-permission', createdAt: 1 }] })),
    false,
  )
  assert.equal(waiting({ runtimeState: { state: 'idle' } as RuntimeExecution }), false)
})
