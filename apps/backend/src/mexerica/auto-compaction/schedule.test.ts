import { expect, mock, test } from 'bun:test'

import { parseSessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'

import { compactionDecision, eligibleCompactSnapshot, matchesCompactionTarget } from './policy'
import { scheduleContextCompaction } from './schedule'
import { DEFAULT_AUTO_COMPACTION } from './settings'

const usage = { model: 'fictitious-model', usedTokens: 300_000, limitTokens: 1_000_000 }

const snapshot = (
  contextUsage: unknown = usage,
  commands: unknown = [{ name: 'compact', description: 'Summarize' }],
) =>
  parseSessionExecutionState({
    schemaVersion: 2,
    state: 'idle',
    phase: 'idle',
    label: 'Ready',
    epoch: 'epoch-1',
    revision: 16,
    contextUsage,
    commands,
    actions: { send: true, steer: false, cancel: false },
    tools: [],
  })

const turn = {
  teamId: 'one',
  sessionId: 'conversation',
  userId: 'person',
  turnId: 'message',
  replyId: 'reply',
  completedAt: new Date(),
  synthetic: false,
  snapshot: Promise.resolve(snapshot()),
}

const deps = () => ({
  read: mock(async () => DEFAULT_AUTO_COMPACTION),
  queued: mock(async () => false),
  attempted: mock(async () => false),
  rearm: mock(async () => {}),
  enqueue: mock(async () => ({ inserted: true })),
})

test('honors the default threshold, provider limits and completed manual compact commands', () => {
  expect(compactionDecision(DEFAULT_AUTO_COMPACTION, usage)).toBe('compact')
  expect(compactionDecision(DEFAULT_AUTO_COMPACTION, { ...usage, usedTokens: 299_999 })).toBe(
    'rearm',
  )
  expect(compactionDecision(DEFAULT_AUTO_COMPACTION, { ...usage, limitTokens: 300_000 })).toBe(
    'skip',
  )
  expect(
    compactionDecision(DEFAULT_AUTO_COMPACTION, {
      ...usage,
      usedTokens: 127_000,
      limitTokens: 128_000,
    }),
  ).toBe('rearm')
  expect(compactionDecision({ ...DEFAULT_AUTO_COMPACTION, enabled: false }, usage)).toBe('skip')
  expect(compactionDecision(DEFAULT_AUTO_COMPACTION, usage, '/compact keep decisions')).toBe('skip')
})

test('only uses valid reported context and an advertised compact command', () => {
  expect(eligibleCompactSnapshot(snapshot(usage, []))).toBeNull()
  expect(eligibleCompactSnapshot(snapshot({ ...usage, usedTokens: NaN }))).toBeNull()
  expect(eligibleCompactSnapshot(snapshot({ ...usage, limitTokens: 0 }))).toBeNull()
  expect(eligibleCompactSnapshot(snapshot(usage))?.usage).toEqual(usage)
})

test('allows harmless snapshot revisions but not a different runtime or context reading', () => {
  const current = snapshot()!
  const target = { sessionId: 'native', epoch: 'epoch-1', revision: 16, usage }

  expect(matchesCompactionTarget(target, { ...current, revision: 17 })).toBe(true)
  expect(matchesCompactionTarget(target, { ...current, revision: 15 })).toBe(false)
  expect(matchesCompactionTarget(target, { ...current, epoch: 'epoch-2' })).toBe(false)
  expect(
    matchesCompactionTarget(target, {
      ...current,
      revision: 17,
      contextUsage: { ...usage, usedTokens: 350_000 },
    }),
  ).toBe(false)
})

test('enqueues the completed reply using the original turn id and exact runtime state', async () => {
  const store = deps()

  await scheduleContextCompaction(turn, store)

  expect(store.read).toHaveBeenCalledWith('one')
  expect(store.enqueue).toHaveBeenCalledWith(
    expect.objectContaining({
      source: 'context_threshold',
      teamId: 'one',
      turnId: 'message',
      threshold: {
        model: usage.model,
        epoch: 'epoch-1',
        revision: 16,
        replyId: 'reply',
        limit: usage.limitTokens,
      },
    }),
  )
})

test('does not schedule with a queued message, while still over the limit after an attempt, or for a synthetic turn', async () => {
  const store = deps()

  store.queued.mockResolvedValueOnce(true)
  await scheduleContextCompaction(turn, store)
  store.attempted.mockResolvedValueOnce(true)
  await scheduleContextCompaction(turn, store)
  await scheduleContextCompaction({ ...turn, synthetic: true }, store)
  expect(store.enqueue).not.toHaveBeenCalled()

  const reduced = snapshot({ ...usage, usedTokens: 140_000 })

  await scheduleContextCompaction(
    { ...turn, synthetic: true, snapshot: Promise.resolve(reduced) },
    store,
  )
  expect(store.rearm).toHaveBeenCalledWith(turn.sessionId, usage.model, turn.completedAt)
})

const scheduled = async (
  usedTokens: number,
  model: string,
  limitTokens: number,
  settings = DEFAULT_AUTO_COMPACTION,
) => {
  const calls = { ...deps(), read: mock(async () => settings) }

  await scheduleContextCompaction(
    { ...turn, snapshot: Promise.resolve(snapshot({ model, usedTokens, limitTokens })) },
    calls,
  )

  return { queued: calls.enqueue.mock.calls.length, rearmed: calls.rearm.mock.calls.length }
}
const queued = { queued: 1, rearmed: 0 }
const below = { queued: 0, rearmed: 1 }

test('a long Codex conversation is summarized before its price step', async () => {
  expect(await scheduled(239_999, 'gpt-6.2-sol', 500_000)).toEqual(below)
  expect(await scheduled(240_000, 'gpt-6.2-sol', 500_000)).toEqual(queued)
  expect(await scheduled(180_000, 'openrouter/x-ai/grok-4.7', 500_000)).toEqual(queued)
  expect(await scheduled(80_000, 'claude-haiku-5-5[1m]', 1_000_000)).toEqual(queued)
})

test('a saved limit wins over the price step, 300K included', async () => {
  for (const compactAtTokens of [300_000, 500_000]) {
    const saved = { enabled: true, compactAtTokens, automatic: false }

    expect(await scheduled(compactAtTokens - 1, 'gpt-6.2-sol', 1_000_000, saved)).toEqual(below)
    expect(await scheduled(compactAtTokens, 'gpt-6.2-sol', 1_000_000, saved)).toEqual(queued)
  }
})

test('a model without a price step keeps the 300K default', async () => {
  for (const model of ['claude-opus-5-6', 'github-copilot/gpt-6.2-sol', 'sonnet']) {
    expect(await scheduled(299_999, model, 1_000_000)).toEqual(below)
    expect(await scheduled(300_000, model, 1_000_000)).toEqual(queued)
  }
})

test('a window that ends before the price step changes nothing', async () => {
  expect(await scheduled(260_000, 'gpt-6.3-astra', 272_000)).toEqual(below)
  expect(await scheduled(190_000, 'gemini-3.1-pro-preview', 200_000)).toEqual(below)
})

test('a price that starts at the step protects a window of exactly that size', async () => {
  expect(await scheduled(180_000, 'grok-4.7', 200_000)).toEqual(queued)
  expect(await scheduled(180_000, 'grok-4.7', 199_999)).toEqual(below)
  expect(await scheduled(180_000, 'grok-build-latest', 500_000)).toEqual(queued)
})

test("the haiku alias is protected only with Haiku 5.5's window", async () => {
  expect(await scheduled(80_000, 'haiku', 1_000_000)).toEqual(queued)
  expect(await scheduled(80_000, 'haiku', 200_000)).toEqual(below)
})
