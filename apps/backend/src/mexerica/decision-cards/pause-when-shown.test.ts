// MEP-2091: a card's request is on record before its buttons are sent. A turn that closed its
// stream in between dropped the buttons, and nobody could answer.
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import '@/routes/agent'

import { expect, test } from 'bun:test'

import type { AgentRun } from '@/routes/agent/types'
import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import type { UIMessage } from 'ai'

import { useChatPreviewFinish } from '@/lib/test/doubles/chat-preview-finish'
import { useChatPreviewPrepare } from '@/lib/test/doubles/chat-preview-prepare'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useDb } from '@/lib/test/doubles/db'
import { useRedis } from '@/lib/test/doubles/redis'

import { pauseWhenShown } from './pause-when-shown'

useRedis({ redisEnabled: () => false, withRedis: async () => null })
useDb({
  db: () => ({
    collection: () => ({
      findOne: async () => null,
      findOneAndUpdate: async () => null,
      updateOne: async () => ({}),
    }),
  }),
} as never)
useChatPreviewPrepare({
  preparePreviewTurn: () =>
    Promise.resolve({
      memory: null,
      systemPrompt: undefined,
      message: 'prompt',
      freshSessionMessage: () => 'prompt',
      carried: [],
      openPromptSuggestion: () => Promise.resolve(),
      clearActiveTurn: () => Promise.resolve(),
    }),
  carriedUserMessages: () => [],
})
useChatPreviewFinish({ finishPreviewTurn: () => Promise.resolve() })
useFakeRuntimeRequests()

let onPrompt = () => Promise.resolve()

useClaudeCodePreviewRuntime({
  runClaudeCodePreviewPrompt: async () => {
    await onPrompt()

    return { stopReason: 'end_turn' }
  },
})

const { registerPreviewWait, resolvePreviewDecision } =
  await import('@/lib/claude-code-preview/decision-waiter')
const { publishPreviewFrame } = await import('@/lib/claude-code-preview/run-frame-bridge')
const { awaitDecisionOnce } = await import('@/lib/claude-code-preview/preview-tools/decision-wait')
const { approveAppForComputerUse } =
  await import('@/lib/claude-code-preview/preview-tools/local-cua-approval')
const { askChatCard } = await import('@/mexerica/computer-access/access-card')
const { resolvePreviewWaitFromChat } = await import('@/routes/agent/chat-preview-resume')
const { runClaudeCodePreviewChatTurn } = await import('@/routes/agent/chat-preview-turn')
const { createAgentRun, registerAgentRun } = await import('@/routes/agent/run-registry')

type Frame = { type: string; toolCallId?: string }
const framesOf = (run: AgentRun) =>
  run.frames.map((frame) => JSON.parse(frame.slice('data: '.length)) as Frame)

async function until(condition: () => boolean, ms: number) {
  const deadline = Date.now() + ms

  while (!condition() && Date.now() < deadline) await Bun.sleep(5)
}

const USER = 'user-buttons'
const timeoutMs = 20_000

const runTurn = (run: AgentRun, sessionId: string, onRunHandoff?: (run: AgentRun) => void) =>
  runClaudeCodePreviewChatTurn({
    run,
    sessionId,
    onRunHandoff,
    teamId: 'team-1',
    userId: USER,
    messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'go' }] }] as UIMessage[],
    origin: 'user',
    firstMessage: 'go',
    locale: 'en-US',
    endpoint: { url: 'ws://openab-team-t1.openab-runtimes.svc:8080/acp', authKey: 'k' },
  })

test.each([
  [
    'screen control',
    (ctx: never, register: typeof registerPreviewWait) =>
      approveAppForComputerUse(
        ctx,
        { message: 'Control Finder', meta: {} },
        {
          bypass: async () => false,
          publish: publishPreviewFrame,
          register,
          await: awaitDecisionOnce,
          timeoutMs,
          ownerBotChat: async () => false,
        },
      ),
  ],
  [
    'computer access',
    (ctx: never, register: typeof registerPreviewWait) =>
      askChatCard(
        ctx,
        { toolName: 'local_cua', line: 'Can I?', deviceId: 'mac', access: 'screen' },
        { publish: publishPreviewFrame, register, awaitDecision: awaitDecisionOnce, timeoutMs },
      ),
  ],
])(
  'the %s card keeps its buttons when the turn sees the request first',
  async (name, ask) => {
    const sessionId = `conv-buttons-${name}`
    const run = createAgentRun(USER, sessionId, `stream-${name}`)
    let approved: boolean | undefined

    registerAgentRun(run)
    onPrompt = async () => {
      const answer = ask(
        { userId: USER, sessionId, conversationOwnerUserId: USER, teamId: 'team-1' } as never,
        async (args) => {
          const wait = await registerPreviewWait(args)

          // Longer than two looks of the turn at what is waiting, which come every 500 ms.
          await until(() => run.done, 1_300)

          return wait
        },
      )

      await until(() => run.done, 5_000)
      const toolCallId = framesOf(run).find((f) => f.type === 'tool-approval-request')?.toolCallId

      if (!toolCallId) return
      await resolvePreviewWaitFromChat({
        userId: USER,
        sessionId,
        streamId: `next-${name}`,
        body: {
          id: sessionId,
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
      approved = await answer
    }
    await runTurn(run, sessionId)

    expect(framesOf(run).map(({ type }) => type)).toContain('tool-approval-request')
    expect(run.awaitingDecision).toBe('authorization-rule')
    expect(approved).toBe(true)
  },
  15_000,
)

test('an answer that comes before the buttons leaves the rest of the reply on the open stream', async () => {
  const sessionId = 'conv-buttons-answered'
  const run = createAgentRun(USER, sessionId, 'stream-answered')
  let approved: boolean | undefined
  let open: boolean | undefined

  registerAgentRun(run)
  onPrompt = async () => {
    approved = await approveAppForComputerUse(
      { userId: USER, sessionId, conversationOwnerUserId: USER, teamId: 'team-1' } as never,
      { message: 'Control Finder', meta: {} },
      {
        bypass: async () => false,
        publish: publishPreviewFrame,
        register: async (args) => {
          const wait = await registerPreviewWait(args)

          // The turn looks every 500 ms: it sees the request, then its answer, then the buttons.
          await Bun.sleep(700)
          await resolvePreviewDecision({ ...wait, payload: { decision: 'approved' } })
          await Bun.sleep(700)

          return wait
        },
        await: awaitDecisionOnce,
        timeoutMs,
        ownerBotChat: async () => false,
      },
    )
    open = !run.done
  }
  await runTurn(run, sessionId)

  expect(approved).toBe(true)
  expect(open).toBe(true)
  expect(framesOf(run).map(({ type }) => type)).toContain('tool-output-available')
}, 15_000)

function pausing() {
  const paused: string[] = []
  const cards = pauseWhenShown(({ waitId }) => {
    paused.push(waitId)
  })

  return { paused, cards }
}

const card = (waitId: string, kind: PreviewWait['kind'] = 'authorization-rule') =>
  ({ waitId, kind }) as PreviewWait
const buttons = (toolCallId: string) => ({ type: 'tool-approval-request', toolCallId })

test('a card pauses the turn once, whichever of the two comes first', async () => {
  const { paused, cards } = pausing()

  cards.frame(buttons('shown-first'))
  cards.waiting(card('shown-first'))
  cards.waiting(card('seen-first'))
  cards.frame({ type: 'tool-input-available', toolCallId: 'seen-first' })
  cards.frame(buttons('another'))
  await Promise.resolve()
  expect(paused).toEqual(['shown-first'])

  cards.frame(buttons('seen-first'))
  // Not before the frame is on the stream, which happens in the same step.
  expect(paused).toEqual(['shown-first'])
  await Promise.resolve()
  cards.frame(buttons('seen-first'))
  await Promise.resolve()
  expect(paused).toEqual(['shown-first', 'seen-first'])
})

test('a request answered before its buttons came does not pause the turn afterwards', async () => {
  const { paused, cards } = pausing()

  cards.waiting(card('answered'))
  cards.answered(card('answered'))
  cards.frame(buttons('answered'))
  await Promise.resolve()
  expect(paused).toEqual([])
})

test('a tool the app runs has no buttons to wait for', () => {
  const { paused, cards } = pausing()

  cards.waiting(card('client', 'client-tool'))
  expect(paused).toEqual(['client'])
})

test('a second request whose buttons come after the first stream closes is replayed', async () => {
  const sessionId = 'conv-buttons-two'
  const run = createAgentRun(USER, sessionId, 'first-stream')
  const context = { userId: USER, sessionId, conversationOwnerUserId: USER, teamId: 'team-1' }
  const letSecondRegister = Promise.withResolvers<void>()
  const secondPublished = Promise.withResolvers<string>()
  let secondRun: AgentRun | undefined
  let answers: boolean[] = []
  const ask = (line: string, second = false) =>
    askChatCard(
      context as never,
      { toolName: 'local_cua', line, deviceId: 'mac', access: 'screen' },
      {
        publish: async (ctx, frame) => {
          await publishPreviewFrame(ctx, frame)
          if (second && frame.type === 'tool-approval-request')
            secondPublished.resolve(frame.toolCallId as string)
        },
        register: async (args) => {
          if (second) await letSecondRegister.promise

          return registerPreviewWait(args)
        },
        awaitDecision: awaitDecisionOnce,
        timeoutMs: 5_000,
      },
    )

  registerAgentRun(run)
  onPrompt = async () => {
    const first = ask('First request')

    await until(() => run.done, 2_000)
    const firstId = framesOf(run).find(
      (frame) => frame.type === 'tool-approval-request',
    )?.toolCallId

    expect(firstId).toBeDefined()
    const second = ask('Second request', true)

    letSecondRegister.resolve()
    const secondId = await secondPublished.promise

    expect(framesOf(run).some((frame) => frame.toolCallId === secondId)).toBe(false)
    // The first approval is denied in the Inbox, which does not request a new stream id.
    await resolvePreviewDecision({
      sessionId,
      userId: USER,
      waitId: firstId!,
      payload: { decision: 'rejected' },
    })
    await until(() => Boolean(secondRun?.done), 2_000)
    expect(framesOf(secondRun!).filter((frame) => frame.type === 'tool-approval-request')).toEqual([
      expect.objectContaining({ toolCallId: secondId }),
    ])
    expect(
      framesOf(secondRun!).some(
        (frame) => frame.type === 'tool-input-available' && frame.toolCallId === secondId,
      ),
    ).toBe(true)
    await resolvePreviewDecision({
      sessionId,
      userId: USER,
      waitId: secondId,
      payload: { decision: 'approved' },
    })
    answers = await Promise.all([first, second])
  }

  await runTurn(run, sessionId, (next) => {
    secondRun ??= next
  })
  expect(answers).toEqual([false, true])
}, 8_000)

test('a card sent as another is answered is sent again on the stream that follows', () => {
  const { cards } = pausing()
  const input = (toolCallId: string) => ({ type: 'tool-input-available', toolCallId })
  const native = (toolCallId: string) => ({
    ...buttons(toolCallId),
    approvalId: `openab:w-${toolCallId}`,
  })
  const resumed = () => {
    const sent: Record<string, unknown>[] = []

    cards.resumed((frame) => {
      cards.frame(frame)
      sent.push(frame)
    })

    return sent
  }

  for (const id of ['one', 'two', 'three']) {
    cards.frame(input(id))
    expect(cards.frame(native(id))).toBe(false)
  }
  cards.answered({ ...card('w-one', 'agent-permission'), ref: 'one' })
  expect(resumed()).toEqual([input('two'), native('two'), input('three'), native('three')])

  cards.frame({ type: 'tool-output-error', toolCallId: 'three' })
  cards.answered({ ...card('w-two', 'agent-permission'), ref: 'two' })
  expect(resumed()).toEqual([])
})
