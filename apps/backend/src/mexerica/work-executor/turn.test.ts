// The hooks in a real chat turn; the agent and the saving of the turn are doubles.
import '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { beforeEach, expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useChatPreviewFinish } from '@/lib/test/doubles/chat-preview-finish'
import { useChatPreviewPrepare } from '@/lib/test/doubles/chat-preview-prepare'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useRedis } from '@/lib/test/doubles/redis'
import { IDLE_COMPACTION_SOURCE } from '@/mexerica/idle-compaction/policy'

import type { LastTurn } from './contract'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/openab-acp-client'

const { runClaudeCodePreviewChatTurn } = await import('@/routes/agent/chat-preview-turn')
const { createAgentRun } = await import('@/routes/agent/run-registry')

let written: LastTurn[] = []
let usage: unknown[] = []
let stopReason = 'end_turn'
let failure: Error | undefined

useRedis({ redisEnabled: () => false, withRedis: async () => null })
useAgentDb({
  appendTranscriptMessages: async (args) => ({ isNew: false, count: args.messages.length }),
  getConversationBySessionId: async () => ({ runtimeId: 'r1', runtimeLabel: 'Codex' }) as never,
  agentConversations: () =>
    ({
      findOne: async () => null,
      updateOne: async (_filter: unknown, update: { $set?: { mexericaLastTurn?: LastTurn } }) => {
        if (update.$set?.mexericaLastTurn) written.push(update.$set.mexericaLastTurn)

        return { matchedCount: 1 }
      },
    }) as never,
})
useChatPreviewPrepare({
  preparePreviewTurn: async () => ({
    memory: null,
    systemPrompt: undefined,
    message: 'go',
    freshSessionMessage: () => 'go',
    carried: [],
    openPromptSuggestion: () => Promise.resolve(),
    clearActiveTurn: async () => {},
  }),
  carriedUserMessages: () => [],
})
useChatPreviewFinish({
  finishPreviewTurn: async () => {},
  persistInterruptedPreviewTurn: async () => {},
})
useClaudeCodePreviewRuntime({
  runClaudeCodePreviewPrompt: async (args) => {
    for (const report of usage)
      args.onAgentUpdate?.({ kind: 'turn-usage', ...(report as object) } as PreviewAgentUpdate)
    if (failure) throw failure

    return { stopReason }
  },
})

beforeEach(() => {
  written = []
  usage = []
  stopReason = 'end_turn'
  failure = undefined
})

const report = (...models: string[]) => ({
  usage: { inputTokens: 1 },
  quota: {
    model_usage: models.map((model) => ({ model, token_count: { inputTokens: 1 } })),
  },
})

async function turn(turnSource?: string) {
  const run = createAgentRun('user', 'session', `run-${randomUUID()}`)
  const seen: unknown[] = []

  await runClaudeCodePreviewChatTurn({
    run,
    sessionId: 'session',
    teamId: 'team',
    userId: 'user',
    messages: [{ id: 'm', role: 'user', parts: [{ type: 'text', text: 'go' }] }],
    origin: 'user',
    firstMessage: 'go',
    locale: 'en-US',
    endpoint: { url: 'ws://runtime.invalid/acp', authKey: 'k', provider: 'codex', runtimeId: 'r1' },
    onTurnUsage: (value) => seen.push(value),
    ...(turnSource ? { turnSource } : {}),
  }).catch(() => {})
  await Bun.sleep(0)

  return seen
}

test('records what the connection reported, and still hands the usage on', async () => {
  usage = [report('model-large-1', 'model-small-1')]

  expect(await turn()).toHaveLength(1)
  expect(written).toMatchObject([
    {
      ended: 'normal',
      runtimeId: 'r1',
      runtimeLabel: 'Codex',
      models: ['model-large-1', 'model-small-1'],
      modelSource: 'configured',
    },
  ])
})

test("a model the provider's response named is kept as responded", async () => {
  const call = {
    id: '0b54a3f2-7c1d-4f0e-9a65-1d2c3b4a5f60',
    route: 'google-generate-content',
    modelId: 'gemini-large-2',
    dispatchedAt: 1,
    outcome: 'completed',
    inputTokens: 3,
  }

  usage = [{ usage: { modelCalls: [call] } }]
  await turn()

  expect(written).toMatchObject([{ models: ['gemini-large-2'], modelSource: 'responded' }])
})

test('a connection that reports no model is recorded as such', async () => {
  await turn()

  expect(written).toMatchObject([{ ended: 'normal', models: null }])
})

test('a cancelled or cut turn is interrupted', async () => {
  stopReason = 'cancelled'
  await turn()
  stopReason = 'max_tokens'
  await turn()

  expect(written.map(({ ended }) => ended)).toEqual(['interrupted', 'interrupted'])
})

test('a turn that fails, as with a disconnected provider, is recorded as failed', async () => {
  failure = new Error('provider disconnected')
  await turn()

  expect(written).toMatchObject([{ ended: 'failed', models: null }])
})

test('a compaction is not the work of the turn', async () => {
  await turn(IDLE_COMPACTION_SOURCE)

  expect(written).toEqual([])
})
