// The round a chat turn starts on a person's computer carries the run's own key (MEP-1488): the
// same one its reply stores, never the request's, and in no frame of the stream.
// Enter the routes/agent module graph through its barrel first, so the
// constants ↔ run-pump-helpers cycle initializes in production order.
import '@/routes/agent'

import { describe, expect, test } from 'bun:test'

import { useChatPreviewFinish } from '@/lib/test/doubles/chat-preview-finish'
import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import { useChatPreviewPrepare } from '@/lib/test/doubles/chat-preview-prepare'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'

import { turnUndoContext } from './meta'
import { TURN_PART, runTurnKey, withRunTurnKey } from './reply-key'

import type { UIMessage } from 'ai'

usePlanFirst(noPlanFirst)

const prompts: { undoKey?: string; turnKey?: string }[] = []
const finishes: Record<string, unknown>[] = []

useChatPreviewPrepare({
  preparePreviewTurn: () =>
    Promise.resolve({
      memory: null,
      systemPrompt: undefined,
      message: 'first prompt',
      freshSessionMessage: () => 'first prompt',
      carried: [],
      openPromptSuggestion: () => Promise.resolve(),
      clearActiveTurn: () => Promise.resolve(),
    }),
  carriedUserMessages: () => [],
})
useClaudeCodePreviewRuntime({
  runClaudeCodePreviewPrompt: (args) => {
    prompts.push(args)
    args.onTextDelta('Done.')

    return Promise.resolve({ stopReason: 'end_turn' })
  },
  cancelPreviewConversationSession: () => true,
})
useChatPreviewFinish({
  finishPreviewTurn: (args) => {
    finishes.push(args)

    return Promise.resolve()
  },
  persistInterruptedPreviewTurn: () => Promise.resolve(),
})

const { runClaudeCodePreviewChatTurn } = await import('@/routes/agent/chat-preview-turn')
const { createAgentRun } = await import('@/routes/agent/run-registry')

function turn(streamId: string, requestId: string) {
  const run = createAgentRun('user-1', 'conversation-1', streamId, {
    requestId,
    userId: 'user-1',
    sessionId: 'conversation-1',
    streamId,
    route: '/agent/chat',
    method: 'POST',
  })

  return {
    run,
    sessionId: 'conversation-1',
    teamId: 'team-1',
    userId: 'user-1',
    messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'go' }] }] as UIMessage[],
    origin: 'user' as const,
    firstMessage: 'go',
    locale: 'en-US',
    endpoint: { url: 'ws://runtime.test/acp', authKey: 'k' },
  }
}

describe('the round key of a chat turn', () => {
  test('is the run’s own, reaches its reply, and goes out in no frame', async () => {
    const first = turn('stream-a', 'x-request-id-chosen')
    const second = turn('stream-b', 'x-request-id-chosen')

    await runClaudeCodePreviewChatTurn(first)
    await runClaudeCodePreviewChatTurn(second)
    const [a, b] = prompts.map((prompt) => prompt.undoKey)

    expect(a).toBe(runTurnKey(first.run))
    expect(b).toBe(runTurnKey(second.run))
    expect(a).not.toBe(b)
    expect(prompts.map((prompt) => prompt.turnKey)).toEqual([
      first.run.executionId,
      second.run.executionId,
    ])
    expect(prompts.map((prompt) => prompt.turnKey)).not.toContain('x-request-id-chosen')
    expect(
      turnUndoContext({ ...prompts[0]!, teamId: 't', conversationId: 'c', userId: 'u' }).turnKey,
    ).toBe(a)
    for (const [run, key] of [
      [first.run, a],
      [second.run, b],
    ] as const) {
      expect(run.frames.length).toBeGreaterThan(0)
      expect(run.frames.join('\n')).not.toContain(key!)
    }
    expect(finishes.map((finish) => finish.run)).toEqual([first.run, second.run])

    const stored = await withRunTurnKey(
      first.run,
      { sessionId: 'conversation-1', userId: 'user-1' },
      [{ id: 'stream-a', role: 'assistant', parts: [{ type: 'text', text: 'Done.' }] }],
      () => Promise.resolve(false),
    )

    expect(stored[0]?.parts.at(-1) as unknown).toEqual({ type: TURN_PART, data: { turnKey: a } })
  })
})
