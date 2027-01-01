// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
// A card closes the live stream, and its answer brings a new one. The call that waits for the
// answer deletes the request once it has it, so the turn must move to the new stream before that:
// otherwise the rest of the reply, and any second card, reaches nobody.
import '@/routes/agent'

import { expect, test } from 'bun:test'

import type { AgentRun } from './types'
import type { UIMessage } from 'ai'

import { useChatPreviewFinish } from '@/lib/test/doubles/chat-preview-finish'
import { useChatPreviewPrepare } from '@/lib/test/doubles/chat-preview-prepare'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useDb } from '@/lib/test/doubles/db'
import { useRedis } from '@/lib/test/doubles/redis'

useRedis({ redisEnabled: () => false, withRedis: async () => null })
useDb({
  db: () => ({
    collection: () => ({
      findOne: async () => null,
      findOneAndUpdate: async () => null,
      find: () => ({ toArray: () => Promise.resolve([]) }),
      updateOne: async () => ({}),
    }),
  }),
} as never)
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
useChatPreviewFinish({ finishPreviewTurn: () => Promise.resolve() })

const USER = 'user-card-reply'
const SESSION = 'conv-card-reply'
const requests = useFakeRuntimeRequests()

type Say = (text: string) => void
let onPrompt: (say: Say) => Promise<void> = (_say) => Promise.resolve()

useClaudeCodePreviewRuntime({
  runClaudeCodePreviewPrompt: async (args) => {
    await onPrompt(args.onTextDelta)

    return { stopReason: 'end_turn' }
  },
})

const { decisionListenerCount } = await import('@/lib/claude-code-preview/decision-heard')
const { approveAppForComputerUse } =
  await import('@/lib/claude-code-preview/preview-tools/local-cua-approval')
const { resolvePreviewWaitFromChat } = await import('./chat-preview-resume')
const { runClaudeCodePreviewChatTurn } = await import('./chat-preview-turn')
const { agentRunKey, agentRuns, createAgentRun, registerAgentRun } = await import('./run-registry')

type Frame = { type: string; toolCallId?: string; delta?: string }
const framesOf = (run: AgentRun): Frame[] =>
  run.frames.map((frame) => JSON.parse(frame.slice('data: '.length)) as Frame)
const cardOf = (run: AgentRun) =>
  framesOf(run).find((frame) => frame.type === 'tool-approval-request')?.toolCallId
const textOf = (run: AgentRun) =>
  framesOf(run)
    .map((frame) => (frame.type === 'text-delta' ? frame.delta : ''))
    .join('')

async function until(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + 5_000

  while (!condition()) {
    if (Date.now() > deadline) throw new Error('condition never met')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

/** The bot asks; the person answers on a new stream, and the call reads it while the watcher waits. */
async function askAndApprove(run: AgentRun, app: string, streamId: string): Promise<AgentRun> {
  const answer = approveAppForComputerUse(
    { userId: USER, sessionId: SESSION, conversationOwnerUserId: USER, teamId: 'team-1' } as never,
    { message: `Control ${app}`, meta: {} },
  )

  // The card ends the stream it arrived on.
  await until(() => run.done)
  const toolCallId = cardOf(run)!

  expect(run.awaitingDecision).toBe('authorization-rule')
  await resolvePreviewWaitFromChat({
    userId: USER,
    sessionId: SESSION,
    streamId,
    body: {
      id: SESSION,
      resumeReason: 'approval-decision',
      messages: [
        {
          id: 'm2',
          role: 'assistant',
          parts: [
            {
              type: 'tool-local_cua',
              toolCallId,
              state: 'approval-responded',
              approval: { id: toolCallId, approved: true },
            } as never,
          ],
        },
      ],
    },
  })
  const watcher = requests.hold('list')

  expect(await answer).toBe(true)
  watcher.release()
  const next = agentRuns.get(agentRunKey(USER, streamId))

  if (!next) throw new Error(`Nobody opened ${streamId}`)
  expect(framesOf(next)).toContainEqual(
    expect.objectContaining({ type: 'tool-output-available', toolCallId }),
  )

  return next
}

test('what follows an approved card reaches the stream it was approved on, a second card included', async () => {
  const run = createAgentRun(USER, SESSION, 'stream-first')
  const runs = [run]
  let failure: Error | undefined

  registerAgentRun(run)

  onPrompt = async (say) => {
    try {
      say('Let me look. ')
      runs.push(await askAndApprove(runs[0]!, 'Finder', 'stream-second'))
      say('Finder is open. ')
      runs.push(await askAndApprove(runs[1]!, 'Mail', 'stream-third'))
      say('Done.')
    } catch (error) {
      failure = error as Error
    }
  }

  await runClaudeCodePreviewChatTurn({
    run,
    sessionId: SESSION,
    teamId: 'team-1',
    userId: USER,
    messages: [
      { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'open my mail' }] },
    ] as UIMessage[],
    origin: 'user',
    firstMessage: 'open my mail',
    locale: 'en-US',
    endpoint: { url: 'ws://openab-team-t1.openab-runtimes.svc:8080/acp', authKey: 'k' },
  })

  if (failure) throw failure
  expect(runs.map(textOf)).toEqual(['Let me look. ', 'Finder is open. ', 'Done.'])
  expect(runs.map((each) => each.done)).toEqual([true, true, true])
  await until(() => decisionListenerCount(SESSION) === 0)
})
