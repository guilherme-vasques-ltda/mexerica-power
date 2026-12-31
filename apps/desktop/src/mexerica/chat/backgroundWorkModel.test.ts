import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  buildBackgroundWorkModel,
  commandItemsOf,
  formatBackgroundSummary,
  formatElapsedLabel,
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
    commands: [],
    now: NOW,
  })

  assert.equal(model.hasItems, false)
  assert.equal(model.hasActive, false)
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
    taskReport: { status: 'done', at: new Date(NOW - 60_000).toISOString() },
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
    commands: commandItemsOf(parentRuntime),
    now: NOW,
  })

  assert.equal(model.hasItems, true)
  assert.equal(model.hasActive, true)
  assert.equal(model.activeCount, 3)
  assert.equal(model.doneCount, 1)

  // Ordering: active sub-tasks, then running commands, then recently done sub-tasks.
  assert.deepEqual(
    model.items.map((item) => item.id),
    ['subtask:sub-waiting', 'subtask:sub-running', 'command:tool-1', 'subtask:sub-done-recent'],
  )

  const subTasks = model.items.filter((item) => item.kind === 'subtask')
  const doneItem = subTasks.find((item) => item.sessionId === 'sub-done-recent')

  assert.equal(doneItem?.elapsedSeconds, 240)
  const runningItem = subTasks.find((item) => item.sessionId === 'sub-running')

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
    commands: [],
    now: NOW,
  })

  const subTasks = model.items.filter((item) => item.kind === 'subtask')

  assert.equal(subTasks.length, 1)
  assert.equal(subTasks[0].title, 'Untitled job')
  assert.equal(subTasks[0].elapsedSeconds, null)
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

  const commands = commandItemsOf(parentRuntime)

  assert.equal(commands.length, 1)
  assert.equal(commands[0].outputTruncated, true)
  assert.equal(commands[0].fullOutput, longOutput)
  assert.equal(commands[0].outputPreview.length, OUTPUT_PREVIEW_LIMIT + 1)
  assert.ok(commands[0].outputPreview.endsWith('…'))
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

  const commands = commandItemsOf(parentRuntime)

  assert.equal(commands.length, 1)
  assert.equal(commands[0].outputTruncated, true)
  assert.equal(commands[0].fullOutput.length, OUTPUT_MAX_DISPLAY_LIMIT + 1)
  assert.ok(commands[0].fullOutput.startsWith('…'))
  assert.ok(commands[0].fullOutput.endsWith('-END'))
})

test('a recent sub-task at rest with no record is listed as unconfirmed, not counted as done', () => {
  const model = buildBackgroundWorkModel({
    sessionId: 'parent-1',
    conversations: [[makeConversation({ sessionId: 'no-record' })]],
    runtimeStates: new Map([['no-record', makeRuntime({ state: 'idle', phase: 'idle' })]]),
    commands: [],
    now: NOW,
  })

  assert.equal(model.doneCount, 0)
  assert.deepEqual(
    model.items.map((item) => item.kind === 'subtask' && item.state),
    ['unconfirmed'],
  )
})

test('a sub-task waiting for you is not counted as running', () => {
  const question = { id: 'q', status: 'open', askedAt: new Date(NOW).toISOString() } as never
  const summaryOf = (ids: string[], running: string[] = []) => {
    const model = buildBackgroundWorkModel({
      sessionId: 'parent-1',
      conversations: [
        [...ids, ...running].map((sessionId) =>
          makeConversation({
            sessionId,
            ...(ids.includes(sessionId) ? { inputRequests: [question] } : {}),
          }),
        ),
      ],
      runtimeStates: new Map(running.map((id) => [id, makeRuntime({ state: 'active' })])),
      commands: [],
      now: NOW,
    })

    assert.equal(model.hasActive, true)

    return formatBackgroundSummary(model.activeCount, model.doneCount, model.waitingCount)
  }

  assert.equal(summaryOf(['a']), 'Waiting for you')
  assert.equal(summaryOf(['a', 'b'], ['c']), '1 running · Waiting for you (2)')
  assert.equal(formatBackgroundSummary(2, 1, 1), '1 running · Waiting for you · 1 done')
})
