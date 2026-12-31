import assert from 'node:assert/strict'
import { test } from 'node:test'

import { buildBackgroundWorkModel } from '../chat/backgroundWorkModel.ts'

import type { AgentConversation } from '../../api/agent-types.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

const NOW = Date.now()

const child = (sessionId: string, extra: Partial<AgentConversation> = {}) =>
  ({
    sessionId,
    parentSessionId: 'root',
    title: sessionId,
    createdAt: new Date(NOW - 60_000).toISOString(),
    lastActiveAt: new Date(NOW - 1_000).toISOString(),
    ...extra,
  }) as AgentConversation

const checkpoint = { status: 'done' as const, summary: 's', updatedAt: new Date(NOW).toISOString() }

test('a disconnected, unknown, interrupted or failed sub-task never reads as done', () => {
  const states = new Map<string, RuntimeExecution>([
    ['disconnected', { state: 'disconnected' }],
    ['unknown', { state: 'unknown' }],
    ['interrupted', { state: 'interrupted' }],
    ['failed', { state: 'idle', schemaVersion: 2, phase: 'failed' }],
    ['errored', { state: 'idle', lastOutcome: { error: { message: 'x' } } }],
    ['lost-after-done', { state: 'disconnected' }],
  ])
  const model = buildBackgroundWorkModel({
    sessionId: 'root',
    conversations: [
      [...states.keys(), 'no-record'].map((id) =>
        child(id, id === 'lost-after-done' ? { checkpoint } : {}),
      ),
    ],
    runtimeStates: states,
    commands: [],
    now: NOW,
  })

  assert.equal(model.items.length, 7)
  assert.deepEqual(
    model.items.filter((item) => item.kind === 'subtask' && item.state === 'done'),
    [],
  )
  assert.equal(model.doneCount, 0)
})
