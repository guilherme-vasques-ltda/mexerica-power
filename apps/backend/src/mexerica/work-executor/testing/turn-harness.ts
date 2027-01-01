// A real chat turn around doubles of the agent and of what saves it, for the turn tests.
import '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { afterAll, beforeEach, spyOn } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useChatPreviewFinish } from '@/lib/test/doubles/chat-preview-finish'
import { useChatPreviewPrepare } from '@/lib/test/doubles/chat-preview-prepare'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useRedis } from '@/lib/test/doubles/redis'
import * as dispatch from '@/mexerica/computer-wait/dispatch'
import * as transitions from '@/mexerica/computer-wait/transitions'

import type { HandedTurn, LastTurn } from '../contract'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/openab-acp-client'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'

const { runClaudeCodePreviewChatTurn } = await import('@/routes/agent/chat-preview-turn')
const { createAgentRun } = await import('@/routes/agent/run-registry')

export type Run = ReturnType<typeof createAgentRun>

type Prompt = {
  authorizeComputerWait?: () => Promise<unknown>
  onPromptAccepted?: () => void
  onAgentUpdate?: (update: PreviewAgentUpdate) => void
}

const start = () => ({
  written: [] as LastTurn[],
  handed: undefined as HandedTurn | undefined,
  usage: [] as unknown[],
  stopReason: 'end_turn',
  unsent: false,
  failure: undefined as Error | undefined,
  text: 'go',
  /** What happens while the prompt is out, before it answers or fails. */
  during: (_: Prompt): unknown => undefined,
})

export const agent = start()

export const report = (...models: string[]) => ({
  usage: { inputTokens: 1 },
  quota: {
    model_usage: models.map((model) => ({ model, token_count: { inputTokens: 1 } })),
  },
})

type Update = {
  $set?: Record<string, unknown>
  $unset?: Record<string, unknown>
  $addToSet?: { 'mexericaHandedTurn.models': { $each: string[] } }
}

const conversations = {
  findOne: async () => null,
  updateOne: async (filter: Record<string, unknown>, { $set, $unset, $addToSet }: Update) => {
    const key = filter['mexericaHandedTurn.key'] as string | undefined

    if (key && key !== agent.handed?.key) return { matchedCount: 0 }
    if ($set?.mexericaLastTurn) agent.written.push($set.mexericaLastTurn as LastTurn)
    if ($set?.mexericaHandedTurn) agent.handed = $set.mexericaHandedTurn as HandedTurn
    if ($set?.['mexericaHandedTurn.configured']) agent.handed!.configured = true
    if ($addToSet) agent.handed!.models.push(...$addToSet['mexericaHandedTurn.models'].$each)
    if ($unset && 'mexericaHandedTurn' in $unset) agent.handed = undefined

    return { matchedCount: 1 }
  },
}

/** Installs the doubles for the calling test file. */
export function useTurnDoubles() {
  const dispatched = [
    spyOn(dispatch, 'authorizeComputerWaitPrompt').mockResolvedValue({ id: 'delivery' } as never),
    spyOn(transitions, 'markComputerWaitDispatched').mockResolvedValue(true),
  ]

  afterAll(() => {
    for (const spy of dispatched) spy.mockRestore()
  })
  beforeEach(() => {
    Object.assign(agent, start())
  })
  useRedis({ redisEnabled: () => false, withRedis: async () => null })
  useAgentDb({
    appendTranscriptMessages: async (args) => ({ isNew: false, count: args.messages.length }),
    getConversationBySessionId: async () => ({
      userId: 'user',
      runtimeId: 'r1',
      runtimeLabel: 'Codex',
      mexericaHandedTurn: agent.handed,
    }),
    clearConversationHandedOffTurn: async () => {},
    agentConversations: () => conversations,
  })
  useChatPreviewPrepare({
    preparePreviewTurn: async () => ({
      memory: null,
      systemPrompt: undefined,
      message: agent.text,
      text: agent.text,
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
      await agent.during(args)
      for (const report of agent.usage)
        args.onAgentUpdate?.({ kind: 'turn-usage', ...(report as object) } as PreviewAgentUpdate)
      if (agent.failure) throw agent.failure

      return {
        stopReason: agent.stopReason,
        ...(agent.unsent ? { unsent: true as const } : {}),
      }
    },
  })
}

export async function turn(extra: Partial<PreviewChatTurnArgs> = {}, onRun = (_: Run) => {}) {
  const run = createAgentRun('user', 'session', `run-${randomUUID()}`)
  const seen: unknown[] = []

  onRun(run)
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
    ...extra,
  }).catch(() => {})
  await Bun.sleep(0)

  return seen
}
