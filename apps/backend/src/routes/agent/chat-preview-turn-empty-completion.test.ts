// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A turn that resolves with the "(no response)" sentinel while its last tool
// never reported output means the inner agent is blocked (an unanswered
// permission request). The turn must cancel the inner session so the next
// prompt starts immediately instead of idling into the gateway's 180s
// timeout — and must NOT cancel after a healthy completion.
// Enter the routes/agent module graph through its barrel first, so the
// constants ↔ run-pump-helpers cycle initializes in production order.
import '@/routes/agent'

import { afterAll, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'

import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/openab-acp-client'
import type { UIMessage } from 'ai'

import { systemSender } from '@/lib/agent/message-metadata'
import { useChatPreviewFinish } from '@/lib/test/doubles/chat-preview-finish'
import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import { useChatPreviewPrepare } from '@/lib/test/doubles/chat-preview-prepare'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import * as emptyReply from '@/mexerica/empty-reply/settle'
import { IDLE_COMPACTION_SOURCE } from '@/mexerica/idle-compaction/policy'

usePlanFirst(noPlanFirst)

const ENDPOINT = { url: 'ws://openab-team-t1.openab-runtimes.svc:8080/acp', authKey: 'k' }
const USER = 'user-1'
const SESSION = 'conv-empty'
const TEAM = 'team-1'

const seen = {
  cancels: [] as { teamId: string; conversationId: string }[],
  finishes: [] as Record<string, unknown>[],
  interruptions: [] as Record<string, unknown>[],
}
let promptStopReason = 'end_turn'
let promptResult: ReturnType<typeof mockedPrompt> = mockedPrompt()

function mockedPrompt() {
  return (): ReturnType<
    typeof import('@/lib/claude-code-preview/agent-chat-runtime').runClaudeCodePreviewPrompt
  > => Promise.resolve({ stopReason: promptStopReason })
}
const openPromptSuggestion = mock(async () => {})
let promptBehavior: (args: {
  onTextDelta: (delta: string) => void
  onAgentUpdate?: (update: PreviewAgentUpdate) => void
}) => void = () => {}

useChatPreviewPrepare({
  preparePreviewTurn: () =>
    Promise.resolve({
      memory: null,
      systemPrompt: undefined,
      message: 'first prompt',
      freshSessionMessage: () => 'first prompt',
      carried: [],
      openPromptSuggestion,
      clearActiveTurn: () => Promise.resolve(),
    }),
  carriedUserMessages: () => [],
})
useClaudeCodePreviewRuntime({
  runClaudeCodePreviewPrompt: (args) => {
    promptBehavior(args)

    return promptResult()
  },
  cancelPreviewConversationSession: (teamId: string, conversationId: string) => {
    seen.cancels.push({ teamId, conversationId })

    return true
  },
})
useChatPreviewFinish({
  finishPreviewTurn: (args) => {
    seen.finishes.push(args)

    return Promise.resolve()
  },
  persistInterruptedPreviewTurn: (args) => {
    seen.interruptions.push(args)

    return Promise.resolve()
  },
})

const settleEmptyReply = spyOn(emptyReply, 'settleEmptyReply').mockResolvedValue({})

afterAll(() => {
  settleEmptyReply.mockRestore()
})

const { runClaudeCodePreviewChatTurn } = await import('./chat-preview-turn')
const { createAgentRun } = await import('./run-registry')

function turnArgs(streamId: string) {
  const run = createAgentRun(USER, SESSION, streamId, {
    requestId: `request-${streamId}`,
    userId: USER,
    sessionId: SESSION,
    streamId,
    route: '/agent/chat',
    method: 'POST',
  })

  return {
    run,
    sessionId: SESSION,
    teamId: TEAM,
    userId: USER,
    messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'start' }] }] as UIMessage[],
    origin: 'user' as const,
    firstMessage: 'start',
    locale: 'en-US',
    endpoint: ENDPOINT,
  }
}

beforeEach(() => {
  seen.cancels = []
  seen.finishes = []
  seen.interruptions = []
  openPromptSuggestion.mockClear()
  promptStopReason = 'end_turn'
  promptResult = mockedPrompt()
  promptBehavior = () => {}
})

describe('runClaudeCodePreviewChatTurn empty completion', () => {
  test('passes only completed native prompt snapshots to the durable finish hook', async () => {
    const completionSnapshot = Promise.resolve(null)

    promptResult = () => Promise.resolve({ stopReason: promptStopReason, completionSnapshot })
    await runClaudeCodePreviewChatTurn(turnArgs('stream-compaction-usage'))
    expect(seen.finishes.at(-1)?.compaction).toMatchObject({
      turnId: 'm1',
      synthetic: false,
      snapshot: completionSnapshot,
    })

    promptStopReason = 'cancelled'
    await runClaudeCodePreviewChatTurn(turnArgs('stream-compaction-cancelled'))
    expect(seen.finishes.at(-1)?.compaction).toBeUndefined()
  })

  test('a compaction the person asked for reports its evidence and leaves no message or frame', async () => {
    promptBehavior = (args) => {
      args.onTextDelta('Compaction completed.')
      args.onAgentUpdate?.({
        kind: 'tool',
        toolCallId: 'compaction-1',
        title: 'Context compacted',
        status: 'completed',
      })
    }
    const args = turnArgs('stream-manual-compaction')
    const onManualCompaction = mock(() => {})

    await runClaudeCodePreviewChatTurn({
      ...args,
      turnSource: IDLE_COMPACTION_SOURCE,
      onManualCompaction,
    })
    expect(onManualCompaction).toHaveBeenCalledWith({
      text: 'Compaction completed.',
      step: { status: 'completed', detail: '' },
      usage: undefined,
    })
    expect(seen.finishes).toEqual([])
    expect(seen.interruptions).toEqual([])
    expect(args.run.frames.join('')).not.toMatch(/Compaction completed|Context compacted/)
    expect(args.run.done).toBe(true)
  })

  test('does not replace the next suggestion or persist a synthetic user message after compaction', async () => {
    promptBehavior = (args) => args.onTextDelta('Conversation summarized.')
    const args = turnArgs('stream-compaction-synthetic')

    await runClaudeCodePreviewChatTurn({ ...args, turnSource: IDLE_COMPACTION_SOURCE })
    expect(openPromptSuggestion).not.toHaveBeenCalled()
    expect(seen.finishes.at(-1)?.messages).toEqual([])
  })

  test('a completed native prompt with an unfinished background tool is never cancelled by backend', async () => {
    promptBehavior = (args) => {
      args.onAgentUpdate?.({
        kind: 'tool',
        toolCallId: 'tool-1',
        title: 'Write rbac_scan.py',
        status: 'in_progress',
        rawInput: { file_path: 'rbac_scan.py' },
      })
      args.onTextDelta('_(no response)_')
    }
    await runClaudeCodePreviewChatTurn(turnArgs('stream-empty-1'))

    expect([seen.cancels, openPromptSuggestion.mock.calls]).toEqual([[], []])
  })

  test('only a turn that ran to its end for a person is settled when it wrote no answer', async () => {
    const actors = async (extra: Record<string, unknown> = {}) => {
      settleEmptyReply.mockClear()
      await runClaudeCodePreviewChatTurn({ ...turnArgs('stream-silent'), ...extra })

      return settleEmptyReply.mock.calls.map(([turn]) => turn.actorUserId)
    }

    expect(await actors({ actorUserId: 'teammate' })).toEqual(['teammate'])
    expect(await actors({ channelTurn: true })).toEqual([])
    expect(await actors({ turnSource: IDLE_COMPACTION_SOURCE })).toEqual([])
    for (const reason of ['cancelled', 'max_tokens', 'refusal']) {
      promptStopReason = reason
      expect([reason, await actors()]).toEqual([reason, []])
    }
  })

  test('a reply the model cut keeps its text and says so, once, and only then', async () => {
    const parts = async (reason: string, extra: Record<string, unknown> = {}) => {
      promptStopReason = reason
      promptBehavior = (args) => {
        args.onAgentUpdate?.({
          kind: 'tool',
          toolCallId: 'cut-call',
          title: 'Write',
          status: 'in_progress',
          rawInput: {},
        })
        args.onTextDelta('Half of the answer')
      }
      const args = { ...turnArgs(`stream-cut-${reason}`), ...extra }

      await runClaudeCodePreviewChatTurn(args)

      return { parts: seen.finishes.at(-1)?.orderedParts as UIMessage['parts'], run: args.run }
    }
    const cut = await parts('max_tokens')

    expect(cut.parts.slice(-2)).toEqual([
      { type: 'text', text: 'Half of the answer' },
      expect.objectContaining({ type: 'turn-interrupted', code: 'reply_cut' }),
    ])
    expect(cut.parts).toContainEqual(
      expect.objectContaining({ toolCallId: 'cut-call', state: 'output-error' }),
    )
    expect(cut.run.frames.filter((frame) => frame.includes('reply_cut'))).toHaveLength(1)
    expect(cut.run.ranToEnd).toBeUndefined()
    expect(seen.interruptions).toEqual([])
    for (const reason of ['end_turn', 'cancelled', 'refusal', 'something_new'])
      expect(JSON.stringify((await parts(reason)).parts)).not.toContain('turn-interrupted')
    const compaction = await parts('max_tokens', { turnSource: IDLE_COMPACTION_SOURCE })

    expect(JSON.stringify(compaction.parts)).not.toContain('turn-interrupted')
  })

  test('a reply cut before its first word still says so', async () => {
    promptStopReason = 'max_tokens'
    await runClaudeCodePreviewChatTurn(turnArgs('stream-cut-empty'))

    expect(seen.finishes.at(-1)?.orderedParts).toEqual([
      expect.objectContaining({ type: 'turn-interrupted', code: 'reply_cut' }),
    ])
  })

  test('does not cancel after a healthy completion', async () => {
    promptBehavior = (args) => {
      args.onAgentUpdate?.({
        kind: 'tool',
        toolCallId: 'tool-1',
        title: 'ls',
        status: 'in_progress',
        rawInput: {},
      })
      args.onAgentUpdate?.({
        kind: 'tool',
        toolCallId: 'tool-1',
        title: 'ls',
        status: 'completed',
        rawOutput: 'file.txt',
      })
      args.onTextDelta('Here is the listing.')
    }
    await runClaudeCodePreviewChatTurn(turnArgs('stream-empty-2'))

    expect([seen.cancels, openPromptSuggestion.mock.calls]).toEqual([[], [[]]])
  })

  test('a quiet steer splits the reply and settles cut-off tools without showing a receipt', async () => {
    promptBehavior = (args) => {
      args.onTextDelta('Before the notice. ')
      args.onAgentUpdate?.({
        kind: 'tool',
        toolCallId: 'interrupted-read',
        title: 'Read',
        status: 'in_progress',
      })
      args.onAgentUpdate?.({ kind: 'steering', id: 'notice', text: '', quiet: true })
      args.onTextDelta('After the notice.')
    }
    await runClaudeCodePreviewChatTurn(turnArgs('quiet-steer-boundary'))
    const parts = seen.finishes[0]?.orderedParts as UIMessage['parts']

    expect(parts.filter((part) => part.type === 'text')).toEqual([
      { type: 'text', text: 'Before the notice. ' },
      { type: 'text', text: 'After the notice.' },
    ])
    expect(parts.some((part) => part.type === 'data-steering')).toBe(false)
    expect(parts).toContainEqual(
      expect.objectContaining({ toolCallId: 'interrupted-read', state: 'output-error' }),
    )
    expect(seen.cancels).toEqual([])
  })

  test('uses the runtime cancellation response as the turn boundary', async () => {
    promptStopReason = 'cancelled'
    promptBehavior = (args) => {
      args.onTextDelta('Partial work.')
      args.onAgentUpdate?.({
        kind: 'tool',
        toolCallId: 'tool-cancelled',
        title: 'Long command',
        status: 'in_progress',
        rawInput: { command: 'sleep 30' },
      })
    }
    const args = turnArgs('stream-cancelled')
    let resolvePrompt: ((result: { stopReason: string }) => void) | undefined
    let markPromptEntered: (() => void) | undefined
    const promptEntered = new Promise<void>((resolve) => {
      markPromptEntered = resolve
    })

    promptResult = () =>
      new Promise((resolve) => {
        resolvePrompt = resolve
        markPromptEntered?.()
      })
    const turn = runClaudeCodePreviewChatTurn(args)

    await promptEntered
    expect(args.run.done).toBe(false)
    resolvePrompt?.({ stopReason: 'cancelled' })
    // A stopped turn is not a finished one: nothing may remind its agent to answer.
    expect(await turn).toBe('cancelled')

    expect(seen.finishes).toHaveLength(1)
    expect([seen.interruptions, openPromptSuggestion.mock.calls]).toEqual([[], []])
    expect(args.run.done).toBe(true)
    expect(args.run.frames.join('')).toContain('atlas-turn-complete')
  })

  test('a turn this backend aborted is persisted as interrupted, not completed', async () => {
    const args = turnArgs('stream-aborted')

    promptBehavior = (prompt) => {
      prompt.onAgentUpdate?.({
        kind: 'tool',
        toolCallId: 'tool-running',
        title: 'Terminal',
        status: 'in_progress',
        rawInput: {},
      })
      args.run.abortController.abort()
      prompt.onTextDelta('_(no response)_')
    }
    promptStopReason = 'cancelled'
    expect(await runClaudeCodePreviewChatTurn(args)).toBe('cancelled')

    expect(seen.finishes).toEqual([])
    expect(seen.interruptions).toHaveLength(1)
    const parts = seen.interruptions[0]?.orderedParts as Record<string, unknown>[]

    expect(parts).toEqual([
      { type: 'data-mexerica-proof', data: expect.objectContaining({ unconfirmed: 1 }) },
      expect.objectContaining({
        toolCallId: 'tool-running',
        state: 'output-error',
        errorText: 'Interrupted before the tool finished.',
      }),
    ])
    expect(args.run.done).toBe(true)
  })

  test('automatic Berga turns and 24-hour waits keep their boundary and never look stopped as finished', async () => {
    const automatic = (streamId: string) => ({
      ...turnArgs(streamId),
      origin: 'trigger' as const,
      messages: [
        {
          id: 'm1',
          role: 'user' as const,
          metadata: systemSender('berga-autopilot:auto', 'Berga Autopilot'),
          parts: [{ type: 'text' as const, text: 'Automatic reply.' }],
        },
      ],
    })

    // A completed automatic turn stays finished, so its due notices still fire.
    expect(await runClaudeCodePreviewChatTurn(automatic('stream-berga-auto'))).toBeUndefined()

    // A stopped automatic turn is cancelled, so no reminder wakes it again.
    promptStopReason = 'cancelled'
    expect(await runClaudeCodePreviewChatTurn(automatic('stream-berga-auto-stopped'))).toBe(
      'cancelled',
    )

    // A 24-hour held send stopped before dispatch is cancelled as well (MEP-796).
    const held = turnArgs('stream-wait-24h')

    promptStopReason = 'end_turn'
    promptBehavior = () => {
      held.run.abortController.abort()
    }

    promptResult = () => Promise.resolve({ stopReason: 'cancelled' })
    expect(
      await runClaudeCodePreviewChatTurn({
        ...held,
        queued: {
          id: 'held-24h',
          renderedText: 'fix it',
          source: 'app',
          receivedAt: new Date().toISOString(),
          computerWait: {
            waitId: 'w-24h',
            expiresAt: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
          },
        },
      }),
    ).toBe('cancelled')
  })

  test('passes commentary and tools to persistence in their runtime order', async () => {
    promptBehavior = (args) => {
      args.onTextDelta('Checking the rules.')
      args.onAgentUpdate?.({
        kind: 'tool',
        toolCallId: 'tool-1',
        title: 'Read',
        status: 'completed',
        rawInput: {},
        rawOutput: 'rules',
      })
      args.onTextDelta('Found 361 suspicious reads.')
    }
    await runClaudeCodePreviewChatTurn(turnArgs('stream-ordered-parts'))

    expect(seen.finishes[0]?.orderedParts).toEqual([
      {
        type: 'data-mexerica-proof',
        data: expect.objectContaining({ read: { files: 1, pages: 0, searches: 0 } }),
      },
      { type: 'text', text: 'Checking the rules.' },
      {
        type: 'tool-Read',
        toolCallId: 'tool-1',
        state: 'output-available',
        input: {},
        startedAt: expect.any(Number),
        completedAt: expect.any(Number),
        output: 'rules',
      },
      { type: 'text', text: 'Found 361 suspicious reads.' },
    ])
  })
})
