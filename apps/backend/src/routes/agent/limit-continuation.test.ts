import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'

import { CodexTurnFailedError } from '@/lib/claude-code-preview/codex-turn-failure'
import { OpenAbRpcError } from '@/lib/claude-code-preview/openab-acp-errors'
import { OPENAB_PROVIDERS } from '@/lib/claude-code-preview/runtime-provider'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useChatPreviewPrepare } from '@/lib/test/doubles/chat-preview-prepare'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useRedis } from '@/lib/test/doubles/redis'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
import type { UIMessage } from 'ai'

const REQUEST = 'send the two emails'
const wrapped = (notice: string) =>
  new OpenAbRpcError(`**Internal Error** (code: -32603)\nInternal error: ${notice}`, -32603)
const detail = (notice: string) =>
  new OpenAbRpcError(`**Internal Error** (code: -32603)\nInternal error\n> ${notice}`, -32603)
const claudeLimit = () => wrapped("You've hit your session limit · resets 8am (UTC)")

/** How each engine says its allowance ran out. An engine without words of its own is given Claude Code's. */
const LIMITS: Partial<Record<OpenAbProvider, () => Error>> = {
  'claude-code': claudeLimit,
  codex: () => new CodexTurnFailedError('You’ve hit your usage limit. Try again at 5:12 PM.'),
  opencode: () =>
    wrapped('The model provider refused the request: Free usage limit reached. Try again later.'),
  grok: () =>
    detail(
      'API error (status 402 Payment Required): Grok Build usage balance exhausted requestId=r1',
    ),
}

/** What the agent did outside, in order. Done twice, it shows twice. */
let effects: string[] = []
let prompts: string[] = []
let persisted: UIMessage[][] = []
let limit: () => Error = claudeLimit
let text = ''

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
    text,
    freshSessionMessage: () => text,
    carried: [],
    openPromptSuggestion: () => Promise.resolve(),
    clearActiveTurn: async () => {},
  }),
  carriedUserMessages: () => [],
})
useClaudeCodePreviewRuntime({
  runClaudeCodePreviewPrompt: async (args) => {
    prompts.push(args.text)
    const send = (name: string) => {
      effects.push(name)
      args.onAgentUpdate?.({
        kind: 'tool',
        toolCallId: `${name}-${String(effects.length)}`,
        title: 'send_email',
        status: 'completed',
        rawInput: { to: name },
        rawOutput: 'sent',
      })
    }

    // Asked for the whole request, an agent starts from its beginning.
    if (args.text.includes(REQUEST)) {
      send('first')
      throw limit()
    }
    send('second')
    args.onTextDelta('Both emails are sent.')

    return { stopReason: 'end_turn' }
  },
})

const { createAgentRun } = await import('./run-registry')
const { runClaudeCodePreviewChatTurn } = await import('./chat-preview-turn')
const { drainPendingUserMessages } = await import('@/lib/agent/pending-messages')

beforeEach(() => {
  effects = []
  prompts = []
  persisted = []
})

const SESSION = 'session-limit'
let turns = 0

async function turn(provider: OpenAbProvider, message: PendingUserMessage, headless: boolean) {
  const run = createAgentRun('owner', SESSION, `run-limit-${String(turns++)}`)

  text = message.renderedText

  return runClaudeCodePreviewChatTurn({
    run,
    sessionId: SESSION,
    userId: 'owner',
    teamId: 'team-limit',
    messages: [{ id: message.id, role: 'user', parts: [{ type: 'text', text }] }],
    origin: 'user',
    firstMessage: REQUEST,
    locale: 'en-US',
    endpoint: { url: 'ws://runtime.invalid/acp', authKey: 'test', provider },
    ...(headless
      ? { startedBy: message, clientResendsRefusal: true, waitsOutUsage: true }
      : { queued: message, direct: true }),
  }).catch((error: unknown) => error)
}

/** Runs the message, then whatever the queue holds, until nothing waits. */
async function untilSettled(
  provider: OpenAbProvider,
  message: PendingUserMessage,
  headless: boolean,
) {
  const ran: PendingUserMessage[] = []
  let waiting = [message]

  while (waiting.length && ran.length < 6) {
    const [next] = waiting

    ran.push(next!)
    await turn(provider, next!, headless)
    waiting = await drainPendingUserMessages('owner', SESSION)
  }

  return ran
}

const sent = (source: string): PendingUserMessage => ({
  id: `m-${source}-${String(turns)}`,
  renderedText: REQUEST,
  source,
  receivedAt: '2026-12-31T00:00:00Z',
  ...(source === 'app'
    ? { chat: { streamId: 's', locale: 'en-US', localTools: false, message: {} as UIMessage } }
    : {}),
})
const lastNotice = () =>
  (persisted.at(-1)?.at(-1)?.parts as { type: string; message?: string }[]).find(
    (part) => part.type === 'turn-interrupted',
  )?.message

for (const provider of OPENAB_PROVIDERS)
  for (const headless of [false, true])
    test(`${provider}, ${headless ? 'a headless turn' : "a person's send"}: a limit after a step records it, and nothing runs again`, async () => {
      limit = LIMITS[provider] ?? claudeLimit
      const ran = await untilSettled(provider, sent(headless ? 'agent.thread' : 'app'), headless)

      expect(effects).toEqual(['first'])
      expect(prompts).toHaveLength(1)
      expect(ran).toHaveLength(1)
      expect(lastNotice()).toContain(
        // Codex's limit was never sent again: its reply keeps only Codex's own words.
        provider === 'codex'
          ? 'You’ve hit your usage limit.'
          : 'Ask it to continue if you want. Steps already run: send_email x1.',
      )
    })
