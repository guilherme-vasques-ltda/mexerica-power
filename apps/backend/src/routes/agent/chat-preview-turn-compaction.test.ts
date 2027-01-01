// MEP-1981: however a compaction ends, its command and output never become messages.
import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'

import type { CompactionEvidence } from '@/mexerica/manual-compaction/outcome'
import type { UIMessage } from 'ai'

import { OpenAbConnectionLostError } from '@/lib/claude-code-preview/openab-acp-errors'
import { RunHandoff } from '@/lib/lifecycle'
import { useChatPreviewFinish } from '@/lib/test/doubles/chat-preview-finish'
import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import { useChatPreviewPrepare } from '@/lib/test/doubles/chat-preview-prepare'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { IDLE_COMPACTION_SOURCE } from '@/mexerica/idle-compaction/policy'

usePlanFirst(noPlanFirst)

const USER = 'user-compaction'
const SESSION = 'conv-compaction'

let stored: string[] = []
let cleared: unknown[] = []
let prompt: () => Promise<{ stopReason: string }> = async () => ({ stopReason: 'end_turn' })

const store = (name: string) => () => {
  stored.push(name)

  return Promise.resolve()
}

useChatPreviewPrepare({
  preparePreviewTurn: () =>
    Promise.resolve({
      memory: null,
      systemPrompt: undefined,
      message: '/compact',
      freshSessionMessage: () => '/compact',
      carried: [],
      openPromptSuggestion: () => Promise.resolve(),
      clearActiveTurn: (options?: unknown) => {
        cleared.push(options)

        return Promise.resolve()
      },
    }),
  carriedUserMessages: () => [],
})
useClaudeCodePreviewRuntime({
  runClaudeCodePreviewPrompt: async (args) => {
    await args.beforePrompt?.()
    args.onTextDelta('Compacting')

    return await prompt()
  },
})
useChatPreviewFinish({
  finishPreviewTurn: store('finished'),
  persistInterruptedPreviewTurn: store('interrupted'),
  persistHandedOffPreviewTurn: store('handed-off'),
})

const { runClaudeCodePreviewChatTurn } = await import('./chat-preview-turn')
const { createAgentRun } = await import('./run-registry')

type Kind = 'manual' | 'idle' | 'person'
type Run = ReturnType<typeof createAgentRun>

async function turn(kind: Kind, end: (run: Run) => Promise<{ stopReason: string }>) {
  stored = []
  cleared = []
  const seen: CompactionEvidence[] = []
  const run = createAgentRun(USER, SESSION, crypto.randomUUID())

  prompt = () => end(run)
  const ended = await runClaudeCodePreviewChatTurn({
    run,
    sessionId: SESSION,
    teamId: 'team',
    userId: USER,
    messages: [
      { id: 'm1', role: 'user', parts: [{ type: 'text', text: '/compact' }] },
    ] as UIMessage[],
    origin: 'user',
    firstMessage: 'hi',
    locale: 'en-US',
    endpoint: { url: 'ws://openab-team-t1.openab-runtimes.svc:8080/acp', authKey: 'k' },
    ...(kind === 'person' ? {} : { turnSource: IDLE_COMPACTION_SOURCE }),
    ...(kind === 'manual'
      ? {
          onManualCompaction: (evidence: CompactionEvidence) => {
            seen.push(evidence)
          },
        }
      : {}),
  }).catch((error: unknown) => error)

  return { ended, seen, frames: run.frames.join('') }
}

const stopped = async (run: Run) => {
  run.abortController.abort()

  return { stopReason: 'cancelled' }
}
const lost = async () => {
  throw new OpenAbConnectionLostError('restart', true)
}
const failed = async () => {
  throw new Error('boom')
}
const restarted = async (run: Run) => {
  run.abortController.abort(new RunHandoff())

  return await new Promise<never>(() => {})
}

beforeEach(() => {
  stored = []
})

test('stopped, dropped, failed or handed to another replica, a compaction stores nothing', async () => {
  for (const kind of ['manual', 'idle'] as const)
    for (const end of [stopped, lost, failed, restarted]) {
      const { seen } = await turn(kind, end)

      expect([kind, end.name, stored]).toEqual([kind, end.name, []])
      // The command went out and no answer came: that is all the app may say.
      expect(seen).toEqual(kind === 'manual' ? [{ text: '' }] : [])
    }
})

test('the same endings of a person’s turn are still stored', async () => {
  const kept = []

  for (const end of [stopped, lost, failed, restarted]) {
    await turn('person', end)
    kept.push(stored)
  }
  expect(kept).toEqual([['interrupted'], ['handed-off'], ['interrupted'], ['handed-off']])
})

test('a turn the runtime carries on stays on record for whoever adopts it', async () => {
  for (const end of [lost, restarted]) {
    await turn('manual', end)
    expect(cleared).toContainEqual({ preserveHandoff: true })
  }
})

test('a manual compaction shows nothing of itself in the chat', async () => {
  const { seen, frames } = await turn('manual', async () => ({ stopReason: 'end_turn' }))

  expect(seen).toHaveLength(2)
  expect(stored).toEqual([])
  expect(frames).not.toContain('Compacting')
})
