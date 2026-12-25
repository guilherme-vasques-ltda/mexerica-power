// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A tool registers its wait, stores the card, and only then sends the buttons. The turn looks for
// new waits on its own clock and closes the stream when it finds one: a look in between must not
// leave the person with a card that has no buttons.
import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'

import type { AgentRun } from './types'
import type { UIMessage } from 'ai'

import { useChatPreviewFinish } from '@/lib/test/doubles/chat-preview-finish'
import { useChatPreviewPrepare } from '@/lib/test/doubles/chat-preview-prepare'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useDb } from '@/lib/test/doubles/db'
import { useRedis } from '@/lib/test/doubles/redis'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'

const USER = 'user-card-order'
const SESSION = 'conv-card-order'

/** The write that stores the card, between the wait and its buttons. */
let storeCard: () => Promise<void> = () => Promise.resolve()

useRedis({ redisEnabled: () => false, withRedis: async () => null })
useDb({
  db: () => ({
    collection: () => ({
      findOne: async () => null,
      findOneAndUpdate: async (_filter: unknown, update?: { $push?: object }) => {
        if (update?.$push) await storeCard()

        return null
      },
      updateOne: async () => ({}),
      updateMany: async () => ({}),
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
useFakeRuntimeRequests()

let onPrompt: () => Promise<void> = () => Promise.resolve()

useClaudeCodePreviewRuntime({
  runClaudeCodePreviewPrompt: async () => {
    await onPrompt()

    return { stopReason: 'end_turn' }
  },
})

const { approvedFirst } = await import('@/lib/claude-code-preview/preview-tools/local-cua-approval')
const { findPendingPreviewWait, registerPreviewWait, resolvePreviewDecision } =
  await import('@/lib/claude-code-preview/decision-waiter')
const { recordNativeCuaSummaryRead } =
  await import('@/lib/claude-code-preview/native-cua-summary-receipt')
const { askChatCard } = await import('@/mexerica/computer-access/access-card')
const { resolvePreviewWaitFromChat } = await import('./chat-preview-resume')
const { runClaudeCodePreviewChatTurn } = await import('./chat-preview-turn')
const { agentRunKey, agentRuns, createAgentRun, registerAgentRun } = await import('./run-registry')

type Frame = Record<string, unknown> & { type: string; toolCallId?: string }
const framesOf = (run: AgentRun): Frame[] =>
  run.frames.map((frame) => JSON.parse(frame.slice('data: '.length)) as Frame)
const buttonsOf = (run: AgentRun) =>
  framesOf(run).filter((frame) => frame.type === 'tool-approval-request')
const ctx = {
  userId: USER,
  sessionId: SESSION,
  conversationOwnerUserId: USER,
  teamId: 'team-1',
  agentRuntime: 'codex',
} as never

async function until(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + 4_000

  while (!condition()) {
    if (Date.now() > deadline) throw new Error('condition never met')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

const answerCard = (toolCallId: string, streamId: string, approved: boolean) =>
  resolvePreviewWaitFromChat({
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
              approval: { id: toolCallId, approved },
            } as never,
          ],
        },
      ],
    },
  })

/** Runs a turn whose agent does what `prompt` says, on the stream it starts on. */
async function turn(prompt: (run: AgentRun) => Promise<void>): Promise<void> {
  const run = createAgentRun(USER, SESSION, `stream-${crypto.randomUUID()}`)
  let failure: Error | undefined

  registerAgentRun(run)
  onPrompt = () =>
    prompt(run).catch((error: unknown) => {
      failure = error as Error
    })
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
}

const pressKey = () => {
  let ran = 0
  const { local_cua: call } = approvedFirst(
    {
      definitions: [{ name: 'local_cua' }],
      handlers: () => ({
        local_cua: async () => {
          ran++

          return { content: [{ type: 'text', text: 'ok' }] }
        },
      }),
    },
    ['local_cua'],
  ).handlers(ctx)

  return {
    ran: () => ran,
    result: call!({ tool: 'mac_press_key', arguments: { pid: 42, key: 'enter' } }),
  }
}

const access = () =>
  askChatCard(ctx, { toolName: 'local_cua', line: 'Can I?', deviceId: 'd1', access: 'screen' })

beforeEach(() => {
  storeCard = () => Promise.resolve()
})

test.each([true, false])(
  'a look before the buttons are sent still leaves them on the stream it closes (approved: %p)',
  async (approved) => {
    await turn(async (run) => {
      // The card is still being stored when the turn finds the wait and closes the stream.
      storeCard = () => until(() => run.done)
      const call = pressKey()

      await until(() => run.done)
      const frames = framesOf(run)
      const [buttons] = buttonsOf(run)

      expect(run.awaitingDecision).toBe('authorization-rule')
      expect(buttonsOf(run)).toHaveLength(1)
      expect(buttons).toMatchObject({
        approvalId: buttons!.toolCallId,
        explainable: true,
        hasNativeCuaSummary: true,
      })
      expect(JSON.stringify(buttons)).not.toContain('enter')
      // On the call's own card, and before the end of the stream.
      const order = frames.map((frame) => `${frame.type}:${frame.toolCallId ?? ''}`)

      expect(order.indexOf(`tool-input-available:${buttons!.toolCallId}`)).toBeGreaterThan(-1)
      expect(order.indexOf(`tool-input-available:${buttons!.toolCallId}`)).toBeLessThan(
        order.indexOf(`tool-approval-request:${buttons!.toolCallId}`),
      )
      expect(order.at(-1)).toBe('atlas-stream-done:')
      expect(call.ran()).toBe(0)

      await recordNativeCuaSummaryRead(
        (await findPendingPreviewWait({
          userId: USER,
          sessionId: SESSION,
          waitId: buttons!.toolCallId!,
        }))!,
      )

      expect(await answerCard(buttons!.toolCallId!, 'answer', approved)).not.toBeNull()
      expect((await call.result).isError ?? false).toBe(!approved)
      expect(call.ran()).toBe(approved ? 1 : 0)
      // A second answer finds nothing to answer.
      expect(await answerCard(buttons!.toolCallId!, 'again', true)).toBeNull()
    })
  },
)

test('buttons the call sends after the answer do not open the card again', async () => {
  await turn(async (run) => {
    // Still being stored when the person answers and the turn moves to the new stream.
    storeCard = () => until(() => agentRuns.has(agentRunKey(USER, 'answered-early')))
    const answer = access()

    await until(() => run.done)
    const { toolCallId } = buttonsOf(run)[0]!

    await answerCard(toolCallId!, 'answered-early', true)
    expect(await answer).toBe(true)
    const next = framesOf(agentRuns.get(agentRunKey(USER, 'answered-early'))!)

    expect(next.map((frame) => frame.type)).not.toContain('tool-approval-request')
    expect(next).toContainEqual(expect.objectContaining({ type: 'tool-output-available' }))
  })
})

test('buttons sent in time are sent once', async () => {
  await turn(async (run) => {
    const answer = access()

    await until(() => run.done)
    expect(buttonsOf(run)).toHaveLength(1)
    await answerCard(buttonsOf(run)[0]!.toolCallId!, 'answered', false)
    expect(await answer).toBe(false)
  })
})

test('a card this turn never showed gets no buttons on its stream', async () => {
  const left = { userId: USER, sessionId: SESSION, waitId: 'nuphos-earlier-turn' }

  await registerPreviewWait({ ...left, kind: 'authorization-rule' })
  await turn(async (run) => {
    await until(() => run.done)
    expect(buttonsOf(run)).toHaveLength(0)
  })
  await resolvePreviewDecision({ ...left, payload: { decision: 'rejected' } })
})
