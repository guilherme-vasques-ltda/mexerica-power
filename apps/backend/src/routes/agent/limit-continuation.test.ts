import '@/routes/agent'

import { beforeEach, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { CodexTurnFailedError } from '@/lib/claude-code-preview/codex-turn-failure'
import { OpenAbRpcError } from '@/lib/claude-code-preview/openab-acp-errors'
import { OPENAB_PROVIDERS } from '@/lib/claude-code-preview/runtime-provider'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useChatPreviewPrepare } from '@/lib/test/doubles/chat-preview-prepare'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import { useRedis } from '@/lib/test/doubles/redis'
import { CannotContinueError, stepsOfNote } from '@/mexerica/limit-continuation/note'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'
import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'
import type { UIMessage } from 'ai'

const REQUEST = 'send the two emails'
const wrapped = (notice: string) =>
  new OpenAbRpcError(`**Internal Error** (code: -32603)\nInternal error: ${notice}`, -32603)
const detail = (notice: string) =>
  new OpenAbRpcError(`**Internal Error** (code: -32603)\nInternal error\n> ${notice}`, -32603)
/** As the gateway relays it: its own -32603 around the adapter's error. */
const provider429 = (body: Record<string, unknown>) => {
  const message = `Internal error: The model provider refused the request: 429: ${JSON.stringify(body)}`

  return new OpenAbRpcError(message, -32603, { code: -32603, message })
}
const daily = () =>
  provider429({
    message:
      'Rate limit reached for gpt-x on tokens per day (TPD): Limit 1000, Used 1000. Please try again in 2h0m0s.',
    type: 'tokens',
    param: null,
    code: 'rate_limit_exceeded',
  })

/** How each engine says its allowance ran out. An engine without words of its own relays its provider's. */
const LIMITS: Partial<Record<OpenAbProvider, () => Error>> = {
  'claude-code': () => wrapped("You've hit your session limit · resets 8am (UTC)"),
  codex: () => new CodexTurnFailedError('You’ve hit your usage limit. Try again at 5:12 PM.'),
  opencode: () =>
    wrapped('The model provider refused the request: Free usage limit reached. Try again later.'),
  grok: () =>
    detail(
      'API error (status 402 Payment Required): Grok Build usage balance exhausted requestId=r1',
    ),
  pi: daily,
  'mexerica-engine': () =>
    provider429({
      message: 'You have used today’s IA do Mexerica allowance.',
      type: 'mexerica_ai_error',
      code: 'mexerica_ai_limit',
    }),
}

/** What the agent did outside, in order. Done twice, it shows twice. */
let effects: string[] = []
let prompts: string[] = []
let persisted: UIMessage[][] = []
let rewritten: string[] = []
let lastRun: ReturnType<typeof createAgentRun>
let sessionLost = false
/** The turn ends before the agent did anything. */
let silent = false
let stopped = false
let limit: () => Error = daily
let text = ''

usePlanFirst(noPlanFirst)
useRedis({ redisEnabled: () => false, withRedis: async () => null })
useAgentDb({
  conversationStoppedSince: async () => stopped,
  isTurnRevoked: () => Promise.resolve(false),
  appendTranscriptMessages: (args) => {
    persisted.push(args.messages as unknown as UIMessage[])

    return Promise.resolve({ isNew: false, count: 1, lastIndex: 0 })
  },
  getConversationMessages: async () => [],
  agentMessages: () => ({
    findOne: async () => persisted.at(-1)?.at(-1) ?? null,
    updateOne: async (_filter: unknown, update: { $set: Record<string, string> }) => {
      rewritten.push(update.$set['parts.$.message']!)
    },
  }),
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
    if (args.continuesCutTurn && sessionLost) throw new CannotContinueError(stepsOfNote(args.text))
    await args.authorizeComputerWait?.()
    args.onPromptAccepted?.()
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
      if (!silent) send('first')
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
  rewritten = []
  sessionLost = false
  silent = false
  stopped = false
  together = 0
  sessionsByConversation.delete(`team-limit:${SESSION}`)
})

const SESSION = 'session-limit'
let turns = 0
let together = 0

async function turn(provider: OpenAbProvider, message: PendingUserMessage, headless: boolean) {
  const run = createAgentRun('owner', SESSION, `run-limit-${String(turns++)}`)

  text = message.renderedText
  lastRun = run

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
      ? {
          startedBy: message,
          startedWith: together,
          clientResendsRefusal: true,
          waitsOutUsage: true,
        }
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

for (const provider of [...OPENAB_PROVIDERS, 'mexerica-engine' as const])
  for (const headless of [false, true])
    test(`${provider}, ${headless ? 'a headless turn' : "a person's send"}: a limit after a step goes on from there and repeats nothing`, async () => {
      limit = LIMITS[provider] ?? daily
      const ran = await untilSettled(provider, sent(headless ? 'agent.thread' : 'app'), headless)

      expect(effects).toEqual(['first', 'second'])
      expect(prompts.filter((prompt) => prompt.includes(REQUEST))).toHaveLength(1)
      expect(ran).toHaveLength(2)
      expect(ran[1]).toMatchObject({
        id: `${ran[0]!.id}-after-limit-1`,
        usageHold: expect.any(Object),
        retryAfter: expect.any(String),
      })
      expect(stepsOfNote(prompts[1]!)).toBe('send_email x1')
      expect(persisted[0]!.at(-1)!.parts).toContainEqual(
        expect.objectContaining({
          type: 'turn-interrupted',
          message: expect.stringContaining('goes on from there by itself when the limit renews'),
        }),
      )
    })

const outOfMemory = () => {
  const message =
    'This computer ran out of memory, so this conversation was stopped. Its history is kept.'

  return new OpenAbRpcError(message, -32603, { code: -32603, message }, 'machine_memory_full')
}

for (const headless of [false, true])
  test(`a full memory after a step, ${headless ? 'in a headless turn' : "in a person's send"}: it goes on from there and repeats nothing`, async () => {
    limit = outOfMemory
    const ran = await untilSettled('pi', sent(headless ? 'agent.thread' : 'app'), headless)

    expect(effects).toEqual(['first', 'second'])
    expect(ran).toHaveLength(2)
    expect(ran[1]).toMatchObject({ retryAfter: expect.any(String), usageHold: undefined })
    expect(stepsOfNote(prompts[1]!)).toBe('send_email x1')
    expect(persisted[0]!.at(-1)!.parts).toContainEqual(
      expect.objectContaining({
        type: 'turn-interrupted',
        code: 'memory_waits',
        message: expect.stringMatching(/^The Agent's computer ran out of memory/u),
      }),
    )
  })

test('a request the memory stopped before anything was made goes along, a few times at most', async () => {
  limit = outOfMemory
  silent = true
  const ran = await untilSettled('pi', sent('app'), false)

  expect(ran).toHaveLength(4)
  for (const { renderedText } of ran) expect(renderedText.split(REQUEST)).toHaveLength(2)
  expect(lastNotice()).toContain('Close other programs there, then ask the Agent to continue.')
})

test('a cut reply whose conversation moved to another AI says so, not that it waits', async () => {
  const runtimeFallback = await import('@/lib/claude-code-preview/runtime-fallback')
  const moved = spyOn(runtimeFallback, 'fallBackAfterFailure').mockResolvedValue(true)

  limit = daily
  try {
    const run = await turn('pi', sent('app'), false).then(() => lastRun)
    const said = run.frames.filter((frame) => frame.includes('"turn-interrupted"'))

    expect(said).toHaveLength(2)
    expect(said[0]).toContain('goes on from there by itself when the limit renews')
    expect(said[1]).toContain('moved to another AI and goes on from there by itself')
    expect(said[1]).not.toContain('when the limit renews')
    expect(said[0]).toContain('"code":"limit_waits"')
    expect(said[1]).toContain('"code":"limit_moved"')
    expect(rewritten).toHaveLength(1)
    expect(rewritten[0]).toContain('moved to another AI and goes on from there by itself')
    expect(rewritten[0]).not.toContain('when the limit renews')
  } finally {
    moved.mockRestore()
    await drainPendingUserMessages('owner', SESSION)
  }
})

test('an engine that lost the session stops, and the person is told what was run', async () => {
  sessionLost = true
  limit = daily
  const ran = await untilSettled('pi', sent('app'), false)

  expect(effects).toEqual(['first'])
  expect(ran).toHaveLength(2)
  expect(lastNotice()).toContain(
    'Ask it to continue if you want. Steps already run: send_email x1.',
  )
})

test('an allowance that never comes back by itself is recorded, and nothing waits for it', async () => {
  limit = () =>
    provider429({
      message: 'You exceeded your current quota, please check your plan and billing details.',
      type: 'insufficient_quota',
      param: null,
      code: 'insufficient_quota',
    })
  const ran = await untilSettled('pi', sent('agent.thread'), true)

  expect(effects).toEqual(['first'])
  expect(ran).toHaveLength(1)
})

test('a send held for its computer goes on the same way once the computer took it', async () => {
  const dispatch = await import('@/mexerica/computer-wait/dispatch')
  const transitions = await import('@/mexerica/computer-wait/transitions')
  const authorized = spyOn(dispatch, 'authorizeComputerWaitPrompt').mockResolvedValue({
    id: 'delivery-1',
  } as never)
  const dispatched = spyOn(transitions, 'markComputerWaitDispatched').mockResolvedValue(true)

  limit = daily
  try {
    const ran = await untilSettled(
      'pi',
      {
        ...sent('app'),
        computerWait: {
          waitId: 'w-limit',
          expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
        },
      },
      false,
    )

    expect(effects).toEqual(['first', 'second'])
    expect(ran).toHaveLength(2)
    expect(ran[1]!.computerWait).toBeUndefined()
  } finally {
    authorized.mockRestore()
    dispatched.mockRestore()
  }
})

/** The agent's program closed while it answered. `proof`: it left word that it had begun no tool. */
function crashes(proof: boolean, message = 'Agent process exited unexpectedly') {
  const claimed: string[] = []

  silent = true
  limit = () => new OpenAbRpcError(message, -32603)
  sessionsByConversation.set(`team-limit:${SESSION}`, {
    openabSessionId: 'sess-1',
    client: {
      reclaimPrompt: async (
        _session: string,
        id: string,
        _sentTo?: string,
        unstarted?: boolean,
      ) => {
        if (unstarted) claimed.push(id)

        return unstarted === true && proof
      },
    },
  } as unknown as TeamSession)

  return claimed
}
const asked = (source: string): PendingUserMessage => {
  const message = sent(source)

  if (message.chat) message.chat.message = { id: message.id, role: 'user', parts: [] }

  return message
}

for (const source of ['app', 'agent.thread'])
  test(`an answer cut before any tool, from ${source}, is answered again once, and a second crash is told (MEP-3161)`, async () => {
    const claimed = crashes(true)
    const ran = await untilSettled('pi', asked(source), source !== 'app')

    expect(ran.map(({ id }) => id)).toEqual([ran[0]!.id, `${ran[0]!.id}-after-crash`])
    expect(ran[1]!.retryAfter).toBeUndefined()
    expect(prompts[1]).toContain('answer that request again')
    expect(prompts[1]!.split(REQUEST)).toHaveLength(2)
    expect(claimed).toHaveLength(1)
    expect(persisted[0]!.at(-1)!.parts).toContainEqual(
      expect.objectContaining({
        type: 'turn-interrupted',
        code: 'answers_again',
        message: expect.stringMatching(/^The Agent stopped before it finished this reply/u),
      }),
    )
    expect(lastNotice()).not.toContain('answers again by itself')
  })

test('each way an agent is reported gone has its answer asked for again', async () => {
  for (const message of [
    'Agent process died',
    '**Internal Error** (code: -32603)\nInternal error: Pi stopped unexpectedly (process terminated by signal SIGKILL). Send a message to continue.\n> The agent gave no error details.',
    "**Internal Error** (code: -32603)\nInternal error: Pi ran out of memory: this computer's agents reached their memory limit (3.5 GB) and the system stopped it. Send a message to continue.",
  ]) {
    crashes(true, message)
    expect(await untilSettled('pi', asked('app'), false)).toHaveLength(2)
  }
})

test('a failure of an agent still there is told, and its proof is not even asked for', async () => {
  const claimed = crashes(true, 'The model provider refused the request')

  expect(await untilSettled('pi', asked('app'), false)).toHaveLength(1)
  expect(claimed).toEqual([])
})

test('several messages answered together are not asked again, since only one would be', async () => {
  const claimed = crashes(true)

  together = 1
  expect(await untilSettled('pi', asked('agent.thread'), true)).toHaveLength(1)
  expect(claimed).toEqual([])
})

test('without proof, after a tool, after a Stop, with a file or switched off, nothing is asked again', async () => {
  const once = async (message = asked('app')) => (await untilSettled('pi', message, false)).length

  crashes(false)
  expect(await once()).toBe(1)
  crashes(true)
  silent = false
  expect(await once()).toBe(1)
  crashes(true)
  stopped = true
  expect(await once()).toBe(1)
  stopped = false
  for (const file of [
    { type: 'file', mediaType: 'image/png', url: 'x' },
    { type: 'transfer-upload', groupId: 'g' },
  ]) {
    const withFile = asked('app')

    withFile.chat!.message.parts = [{ type: 'text', text: REQUEST }, file as never]
    expect(await once(withFile)).toBe(1)
  }
  const on = config.mexericaAnswerAgain

  Object.assign(config, { mexericaAnswerAgain: false })
  try {
    expect(await once()).toBe(1)
  } finally {
    Object.assign(config, { mexericaAnswerAgain: on })
  }
  expect(await once()).toBe(2)
})
