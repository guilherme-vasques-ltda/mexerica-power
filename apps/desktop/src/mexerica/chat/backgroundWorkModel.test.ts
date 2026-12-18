import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  buildBackgroundWorkModel,
  formatBackgroundSummary,
  formatElapsedLabel,
  INLINE_VISIBLE_LIMIT,
  OUTPUT_MAX_DISPLAY_LIMIT,
  OUTPUT_PREVIEW_LIMIT,
  RECENT_DONE_WINDOW_MS,
} from './backgroundWorkModel.ts'

import type { AgentConversation } from '../../api/agent-types.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

const NOW = Date.parse('2026-12-18T12:00:00.000Z')

function makeConversation(overrides: Partial<AgentConversation> = {}): AgentConversation {
  return {
    sessionId: 'child-1',
    parentSessionId: 'parent-1',
    title: 'Sub-task',
    createdAt: new Date(NOW - 120_000).toISOString(),
    lastActiveAt: new Date(NOW - 30_000).toISOString(),
    ...overrides,
  } as AgentConversation
}

function makeRuntime(overrides: Partial<RuntimeExecution> = {}): RuntimeExecution {
  return {
    schemaVersion: 2,
    state: 'idle',
    phase: 'idle',
    epoch: 'e1',
    providerEpoch: 'p1',
    ...overrides,
  } as RuntimeExecution
}

test('empty inputs yield an empty model', () => {
  const model = buildBackgroundWorkModel({
    sessionId: 'parent-1',
    conversations: [],
    runtimeStates: new Map(),
    runtimeState: undefined,
    now: NOW,
  })

  assert.equal(model.hasItems, false)
  assert.equal(model.hasActive, false)
  assert.equal(model.totalCount, 0)
  assert.deepEqual(model.items, [])
  assert.equal(formatBackgroundSummary(0, 0), '')
})

test('combines active sub-tasks, running commands, and recent done sub-tasks while dropping stale done ones', () => {
  const running = makeConversation({
    sessionId: 'sub-running',
    title: 'Running research',
    createdAt: new Date(NOW - 95_000).toISOString(),
    lastActiveAt: new Date(NOW - 5_000).toISOString(),
  })
  const waiting = makeConversation({
    sessionId: 'sub-waiting',
    title: 'Waiting approval',
    createdAt: new Date(NOW - 60_000).toISOString(),
    lastActiveAt: new Date(NOW - 2_000).toISOString(),
    inputRequests: [
      { id: 'q1', status: 'open', askedAt: new Date(NOW - 2_000).toISOString() } as never,
    ],
  })
  const recentDone = makeConversation({
    sessionId: 'sub-done-recent',
    title: 'Finished recently',
    createdAt: new Date(NOW - 300_000).toISOString(),
    lastActiveAt: new Date(NOW - 60_000).toISOString(),
  })
  const staleDone = makeConversation({
    sessionId: 'sub-done-stale',
    title: 'Finished long ago',
    createdAt: new Date(NOW - RECENT_DONE_WINDOW_MS - 120_000).toISOString(),
    lastActiveAt: new Date(NOW - RECENT_DONE_WINDOW_MS - 1_000).toISOString(),
  })

  const runtimeStates = new Map<string, RuntimeExecution>([
    ['sub-running', makeRuntime({ state: 'active', phase: 'executing' })],
    ['sub-waiting', makeRuntime({ state: 'idle', phase: 'idle' })],
    ['sub-done-recent', makeRuntime({ state: 'idle', phase: 'idle' })],
    ['sub-done-stale', makeRuntime({ state: 'idle', phase: 'idle' })],
  ])

  const parentRuntime = makeRuntime({
    tools: [
      {
        id: 'tool-1',
        terminal: {
          status: 'running',
          terminalId: 'term-1',
          command: 'pnpm test',
          output: 'running tests...',
        },
      } as never,
    ],
  })

  const model = buildBackgroundWorkModel({
    sessionId: 'parent-1',
    conversations: [[running, waiting, recentDone, staleDone]],
    runtimeStates,
    runtimeState: parentRuntime,
    now: NOW,
  })

  assert.equal(model.hasItems, true)
  assert.equal(model.hasActive, true)
  assert.equal(model.activeCount, 3)
  assert.equal(model.doneCount, 1)
  assert.equal(model.totalCount, 4)

  // Ordering: active sub-tasks, then running commands, then recently done sub-tasks.
  assert.deepEqual(
    model.items.map((item) => item.id),
    ['subtask:sub-waiting', 'subtask:sub-running', 'command:tool-1', 'subtask:sub-done-recent'],
  )

  const doneItem = model.subTasks.find((item) => item.sessionId === 'sub-done-recent')

  assert.equal(doneItem?.elapsedSeconds, 240)
  const runningItem = model.subTasks.find((item) => item.sessionId === 'sub-running')

  assert.equal(runningItem?.elapsedSeconds, 95)

  assert.equal(formatBackgroundSummary(3, 1), '3 running · 1 done')
  assert.equal(formatBackgroundSummary(2, 0), '2 running')
  assert.equal(formatBackgroundSummary(0, 2), '2 done')
})

test('handles missing and invalid timestamps without producing NaN', () => {
  const broken = makeConversation({
    sessionId: 'sub-broken',
    title: '   ',
    createdAt: 'not-a-date',
    lastActiveAt: '',
  })
  const runtimeStates = new Map<string, RuntimeExecution>([
    ['sub-broken', makeRuntime({ state: 'active', phase: 'executing' })],
  ])

  const model = buildBackgroundWorkModel({
    sessionId: 'parent-1',
    conversations: [[broken]],
    runtimeStates,
    runtimeState: undefined,
    now: NOW,
  })

  assert.equal(model.subTasks.length, 1)
  assert.equal(model.subTasks[0].title, 'Untitled task')
  assert.equal(model.subTasks[0].elapsedSeconds, null)
  assert.equal(formatElapsedLabel(null), null)
  assert.equal(formatElapsedLabel(Number.NaN), null)
  assert.equal(formatElapsedLabel(0), null)
  assert.equal(formatElapsedLabel(65), '1m 5s')
})

test('truncates long command output and tracks preview flag', () => {
  const longOutput = 'x'.repeat(OUTPUT_PREVIEW_LIMIT + 120)
  const parentRuntime = makeRuntime({
    tools: [
      {
        id: 'cmd-long',
        terminal: {
          status: 'running',
          terminalId: 'term-long',
          command: 'cat big.log',
          output: longOutput,
        },
      } as never,
    ],
  })

  const model = buildBackgroundWorkModel({
    sessionId: 'parent-1',
    conversations: [],
    runtimeStates: new Map(),
    runtimeState: parentRuntime,
    now: NOW,
  })

  assert.equal(model.commands.length, 1)
  assert.equal(model.commands[0].outputTruncated, true)
  assert.equal(model.commands[0].fullOutput, longOutput)
  assert.equal(model.commands[0].outputPreview.length, OUTPUT_PREVIEW_LIMIT + 1)
  assert.ok(model.commands[0].outputPreview.endsWith('…'))
})

test('supports large lists beyond INLINE_VISIBLE_LIMIT', () => {
  const many = Array.from({ length: INLINE_VISIBLE_LIMIT + 4 }, (_, index) =>
    makeConversation({
      sessionId: `sub-${String(index)}`,
      title: `Worker ${String(index)}`,
      lastActiveAt: new Date(NOW - index * 1000).toISOString(),
    }),
  )
  const runtimeStates = new Map<string, RuntimeExecution>(
    many.map((conv) => [conv.sessionId, makeRuntime({ state: 'active', phase: 'executing' })]),
  )

  const model = buildBackgroundWorkModel({
    sessionId: 'parent-1',
    conversations: [many],
    runtimeStates,
    runtimeState: undefined,
    now: NOW,
  })

  assert.equal(model.totalCount, INLINE_VISIBLE_LIMIT + 4)
  assert.equal(model.activeCount, INLINE_VISIBLE_LIMIT + 4)
})

test('caps huge command output to OUTPUT_MAX_DISPLAY_LIMIT keeping tail', () => {
  const hugeOutput = `START-${'z'.repeat(OUTPUT_MAX_DISPLAY_LIMIT + 500)}-END`
  const parentRuntime = makeRuntime({
    tools: [
      {
        id: 'cmd-huge',
        terminal: {
          status: 'running',
          terminalId: 'term-huge',
          command: 'tail -f huge.log',
          output: hugeOutput,
        },
      } as never,
    ],
  })

  const model = buildBackgroundWorkModel({
    sessionId: 'parent-1',
    conversations: [],
    runtimeStates: new Map(),
    runtimeState: parentRuntime,
    now: NOW,
  })

  assert.equal(model.commands.length, 1)
  assert.equal(model.commands[0].outputTruncated, true)
  assert.equal(model.commands[0].fullOutput.length, OUTPUT_MAX_DISPLAY_LIMIT + 1)
  assert.ok(model.commands[0].fullOutput.startsWith('…'))
  assert.ok(model.commands[0].fullOutput.endsWith('-END'))
})
