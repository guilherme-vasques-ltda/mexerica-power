import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'

import { systemSender } from '@/lib/agent/message-metadata'
import { OpenAbConnectionLostError } from '@/lib/claude-code-preview/openab-acp-errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useChatPreviewPrepare } from '@/lib/test/doubles/chat-preview-prepare'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import { useRedis } from '@/lib/test/doubles/redis'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { UIMessage } from 'ai'

let effects = 0
let reads = false
let failure: () => Error = () => new Error('crashed')
let persisted: UIMessage[][] = []

usePlanFirst(noPlanFirst)
useRedis({ redisEnabled: () => false, withRedis: async () => null })
useAgentDb({
  isTurnRevoked: () => Promise.resolve(false),
  appendTranscriptMessages: (args) => {
    persisted.push(args.messages as unknown as UIMessage[])

    return Promise.resolve({ isNew: false, count: 1, lastIndex: 0 })
  },
  getConversationMessages: async () => [],
  unstoreRequeuedMessages: () => Promise.resolve(),
})
useChatPreviewPrepare({
  preparePreviewTurn: async () => ({
    memory: null,
    accessOptions: {} as never,
    systemPrompt: undefined,
    message: '',
    text: 'send the email',
    freshSessionMessage: () => 'send the email',
    carried: [],
    openPromptSuggestion: () => Promise.resolve(),
    clearActiveTurn: async () => {},
  }),
  carriedUserMessages: () => [],
})
useClaudeCodePreviewRuntime({
  runClaudeCodePreviewPrompt: async (args) => {
    args.onPromptAccepted?.()
    if (!reads) effects++
    args.onAgentUpdate?.({
      kind: 'tool',
      toolCallId: 'call',
      title: reads ? 'mcp__nuphos-tools__channel_read' : 'send_email',
      ...(reads ? { mcpToolId: 'mcp__nuphos-tools__channel_read' } : {}),
      status: 'completed',
      rawInput: {},
      rawOutput: 'done',
    })
    throw failure()
  },
})

const { createAgentRun } = await import('./run-registry')
const { runClaudeCodePreviewChatTurn } = await import('./chat-preview-turn')
const { drainPendingUserMessages } = await import('@/lib/agent/pending-messages')

const SESSION = 'session-acted'
let turns = 0

beforeEach(async () => {
  effects = 0
  reads = false
  failure = () => new Error('crashed')
  persisted = []
  await drainPendingUserMessages('owner', SESSION)
})

const message = (source: string, sender?: string): PendingUserMessage => ({
  id: `m-${String(turns)}`,
  renderedText: 'send the email',
  source,
  receivedAt: '2027-01-01T00:00:00Z',
  ...(sender ? { metadata: systemSender(sender, 'Nuphos') } : {}),
  ...(source === 'app'
    ? { chat: { streamId: 's', locale: 'en-US', localTools: false, message: {} as UIMessage } }
    : {}),
})

const CASES = [
  ['a chat send', message.bind(null, 'app', undefined), false],
  ['a chat wake', message.bind(null, 'agent.resource', 'channel:ops'), true],
  ['a late approval', message.bind(null, 'app', 'nuphos:decision'), false],
  ['another agent’s message', message.bind(null, 'agent.thread', undefined), true],
] as const

async function turn(item: PendingUserMessage, headless: boolean, onCutAfterActing?: () => void) {
  const run = createAgentRun('owner', SESSION, `run-acted-${String(turns++)}`)
  const ended = await runClaudeCodePreviewChatTurn({
    run,
    sessionId: SESSION,
    userId: 'owner',
    teamId: 'team-acted',
    messages: [{ id: item.id, role: 'user', parts: [{ type: 'text', text: item.renderedText }] }],
    origin: 'user',
    firstMessage: item.renderedText,
    locale: 'en-US',
    endpoint: { url: 'ws://runtime.invalid/acp', authKey: 'test' },
    ...(onCutAfterActing ? { onCutAfterActing } : {}),
    ...(headless
      ? { startedBy: item, clientResendsRefusal: true }
      : { queued: item, direct: true }),
  }).catch((error: unknown) => error)

  return { ended, waiting: await drainPendingUserMessages('owner', SESSION) }
}

const notice = () =>
  (persisted.at(-1)?.at(-1)?.parts as { type: string; message?: string }[] | undefined)?.find(
    (part) => part.type === 'turn-interrupted',
  )?.message

for (const [what, item, headless] of CASES) {
  test(`${what} that acted and then failed is not sent again, and lists what was run`, async () => {
    const { waiting } = await turn(item(), headless)

    expect(effects).toBe(1)
    expect(waiting).toEqual([])
    expect(notice()).toContain('Ask it to continue if you want. Steps already run: send_email x1.')
  })

  test(`${what} that only read before it failed is left as before`, async () => {
    reads = true
    await turn(item(), headless)

    expect(notice()).toBeDefined()
    expect(notice()).not.toContain('Ask it to continue')
  })
}

test.each([
  ['acted', false, 1],
  ['only read', true, 0],
])(
  'a turn that %s before its connection was lost says so to whoever started it',
  async (_what, onlyRead, told) => {
    let said = 0

    reads = onlyRead
    failure = () => new OpenAbConnectionLostError('The connection was lost.', true)
    const { ended } = await turn(message('agent.thread'), true, () => said++)

    expect(ended).toBe('connection-lost-after-tools')
    expect(said).toBe(told)
  },
)
