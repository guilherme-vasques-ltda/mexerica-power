// MEP-1574 against a real MongoDB: whose access a turn has after a button of the card. The buttons,
// the queue, the executor, the conversation token and the credential route are the real ones; only
// the runtime and the mail provider are doubles. Runs when TEST_MONGODB_URI is set.
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  spyOn,
  test,
} from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { TURN_PAUSE_LIMITS } from '@/config/mexerica-turn-pause'
import { systemSender } from '@/lib/agent/message-metadata'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { installQueuedTurnStarter } from '@/lib/agent/session-released'
import { configureTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import * as requestStore from '@/lib/claude-code-preview/runtime-request-store'
import * as execution from '@/lib/claude-code-preview/session-execution-state'
import * as composioClient from '@/lib/composio'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { personalCredentials } from '@/models'
import * as agentRoutes from '@/routes/agent'
import { composioRoutes } from '@/routes/personal-credential-handouts'

setDefaultTimeout(120_000)

type Prompt = {
  runtime: { env: Record<string, string> }
  text?: string
  message?: string
  signal: AbortSignal
  onAgentUpdate: (update: Record<string, unknown>) => void
  onTextDelta: (delta: string) => void
}

/** From the limit on, the Bot thinks between steps: long enough for a pause to land on a busy machine. */
const thinks = (signal: AbortSignal, step: number) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, step >= TURN_PAUSE_LIMITS.error ? 15_000 : 20)

    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    })
  })

let onPrompt: (args: Prompt) => Promise<void> = async () => {}

useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: () =>
    Promise.resolve({
      runtime: 'claude-code',
      endpoint: {
        url: 'ws://openab-team-t1.openab-runtimes.svc:8080/acp',
        authKey: 'k',
        external: true,
        provider: 'claude-code',
      },
    }),
  runClaudeCodePreviewPrompt: async (args: unknown) => {
    await onPrompt(args as Prompt)

    return { stopReason: 'end_turn' }
  },
} as never)

const store = await import('./store')
const { turnPauseActive, turnPauseStorage } = await import('./active')
const { livePauseActions } = await import('./live')
const { createTurnPauseRoutes } = await import('./routes')
const { startQueuedTurn } = await import('@/lib/agent/queued-turn')
const { conversationTurnInFlight } = await import('@/lib/agent/run-admission')
const { claimAgentRunForSession } = await import('@/routes/agent/run-registry')
const { stopConversationTurn } = await import('@/routes/agent/run-cancel')

const owner = new ObjectId().toHexString()
const guest = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const bot = `identity-bot-${teamId}`
const other = `identity-other-${teamId}`
const group = `identity-group-${teamId}`
const T0 = new Date('2026-12-21T12:00:00.000Z')

const credentials = new Hono()

credentials.onError(errorHandler)
credentials.route('/teams/:teamId/composio', composioRoutes)

type Turn = { actor: string; home: string; text: string; answers: number[] }

describe.skipIf(!process.env.TEST_MONGODB_URI)('whose access a turn has after the card', () => {
  const turns: Turn[] = []
  const mail: string[] = []
  const spies: { mockRestore: () => void }[] = []
  const { durable } = turnPauseStorage
  const { apiKey } = config.byos.composio
  let failing = false
  let tries = 1

  const readMail = async (env: Record<string, string>) => {
    const response = await credentials.request(`/teams/${teamId}/composio/execute`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.NUPHOS_TOKEN ?? ''}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ tool: 'GMAIL_FETCH_EMAILS', arguments: { max_results: 1 } }),
    })

    return response.status
  }

  const until = async (check: () => unknown) => {
    const end = Date.now() + 50_000

    while (!(await check())) {
      if (Date.now() > end) throw new Error('timed out')
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
  }

  const press = async (who: string, pauseId: string, action: string, body?: object) => {
    const app = new Hono()

    app.onError(errorHandler)
    app.route(
      '/',
      createTurnPauseRoutes({
        enabled: turnPauseActive,
        actions: livePauseActions(stopConversationTurn),
        identify: () => Promise.resolve({ userId: who, teamId, human: true }),
      }),
    )
    const response = await app.request(
      `/conversations/${bot}/mexerica-turn-pause/${pauseId}/${action}`,
      { method: 'POST', ...(body ? { body: JSON.stringify(body) } : {}) },
    )

    return response.status
  }

  let seq = 0
  const open = async () =>
    (await store.openTurnPause({
      teamId,
      sessionId: bot,
      ownerUserId: owner,
      turnKey: `identity-${++seq}`,
      streamId: 'paused-stream',
      code: 'repeat',
      count: 8,
      tool: 'Bash',
      summary: { steps: 8, failed: 8, tools: [{ name: 'Bash', count: 8 }] },
      channelId: group,
      pausedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    }))!

  const say = async (actorUserId: string, text: string) => {
    const message = buildPendingUserMessage({
      renderedText: text,
      source: 'app',
      actorUserId,
      metadata: systemSender('someone', 'Someone'),
    })

    await enqueuePendingUserMessage(owner, bot, {
      ...message,
      chat: {
        locale: 'en',
        localTools: false,
        turnPause: true,
        signedIn: true,
        streamId: `stream-${message.id}`,
        message: { id: message.id, role: 'user', parts: [{ type: 'text', text }] },
      },
    })
    await startQueuedTurn(owner, bot)
  }

  const answered = (count: number) =>
    until(
      () =>
        turns.length >= count && !conversationTurnInFlight(bot) && !conversationTurnInFlight(other),
    )

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await store.setupTurnPauseIndexes()
    configureTurnRunner(agentRoutes as never)
    Object.assign(config.byos.composio, { apiKey: 'test' })
    spies.push(
      spyOn(requestStore, 'runtimeRequestStore').mockResolvedValue({ waits: [] } as never),
      spyOn(execution, 'conversationExecutionState').mockResolvedValue({ state: 'idle' } as never),
      spyOn(composioClient, 'composioAuthConfigId').mockImplementation(async (kit) => `ac_${kit}`),
      spyOn(globalThis, 'fetch').mockImplementation((async (input: string | URL | Request) => {
        const url = new URL(input instanceof Request ? input.url : String(input))

        if (url.host !== 'backend.composio.dev') throw new Error(`no network: ${url.host}`)
        // The arguments the real tool declares: without them the action is refused before it runs.
        if (url.pathname.endsWith('/tools/GMAIL_FETCH_EMAILS'))
          return Response.json({ input_parameters: { properties: { max_results: {} } } })
        if (!url.pathname.includes('/tools/execute/')) return Response.json({ status: 'ACTIVE' })
        mail.push(url.pathname)

        return Response.json({ successful: true, data: { messages: [] }, error: null })
      }) as never),
    )
  })

  beforeEach(async () => {
    installQueuedTurnStarter(null)
    resetTurnRunner()
    config.mexericaTurnPause.enabled = true
    turnPauseStorage.durable = () => true
    turns.length = 0
    mail.length = 0
    failing = false
    tries = 1
    onPrompt = async (args) => {
      const claims = verifyPreviewMcpToken(args.runtime.env.NUPHOS_TOKEN ?? '')
      const turn: Turn = {
        actor: claims?.hum ? claims.sub : (claims?.own ?? ''),
        home: args.runtime.env.NUPHOS_SESSION_ACTOR ?? owner,
        text: [args.text, args.message].join(' '),
        answers: [],
      }

      for (let i = 0; i < tries && !args.signal.aborted; i++) {
        const step = {
          kind: 'tool',
          toolCallId: `call-${turns.length}-${i}`,
          title: 'Bash',
          rawInput: { command: 'mail' },
          acpCall: { tool: 'Bash' },
        }

        args.onAgentUpdate({ ...step, status: 'in_progress' })
        const status = await readMail(args.runtime.env)

        turn.answers.push(status)
        args.onAgentUpdate({
          ...step,
          status: status === 200 && !failing ? 'completed' : 'failed',
        })
        await thinks(args.signal, i + 1)
      }
      // A turn that works and writes nothing is asked once more for its answer, in a turn of its own.
      if (!args.signal.aborted) args.onTextDelta('Done.')
      turns.push(turn)
    }
    await store.turnPauses().deleteMany({ teamId })
    for (const sessionId of [bot, other]) await clearPendingUserMessages(owner, sessionId)
    await agentMessages().deleteMany({ sessionId: { $in: [bot, other] } })
    await agentConversations().deleteMany({ teamId })
    await agentConversations().insertMany(
      [bot, other, group].map((sessionId) => ({
        sessionId,
        teamId,
        userId: owner,
        title: sessionId,
        agentRuntime: 'claude-code',
        claudeCodePreview: true,
        generalAccess: 'none',
        participantIds: [guest],
        firstMessage: 'hi',
        messageCount: 1,
        createdAt: T0,
        lastActiveAt: T0,
        ...(sessionId === group ? { kind: 'channel', agentSessionIds: [bot, other] } : {}),
      })) as never,
    )
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Test',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: T0,
      updatedAt: T0,
      members: [owner, guest].map((id) => ({
        userId: new ObjectId(id),
        role: 'EDITOR' as const,
        joinedAt: T0,
      })),
    })
    await personalCredentials().deleteMany({ userId: owner })
    await personalCredentials().insertOne({
      _id: new ObjectId(),
      userId: owner,
      provider: 'gmail',
      teamId,
      login: 'owner@example.test',
      providerUserId: 'x',
      composioAccountId: 'ca_owner',
      encryptedRefreshToken: null,
      accessTokenExpiresAt: null,
      createdAt: T0,
      updatedAt: T0,
    } as never)
  })

  afterEach(() => {
    config.mexericaTurnPause.enabled = false
    turnPauseStorage.durable = durable
  })

  afterAll(async () => {
    for (const spy of spies) spy.mockRestore()
    Object.assign(config.byos.composio, { apiKey })
    await personalCredentials().deleteMany({ userId: owner })
    await agentConversations().deleteMany({ teamId })
    await agentMessages().deleteMany({ sessionId: { $in: [bot, other] } })
    await store.turnPauses().deleteMany({ teamId })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await closeDb()
  })

  test('Continue pressed by a teammate runs with the teammate’s own access', async () => {
    expect(await press(guest, (await open())._id, 'continue')).toBe(200)
    await answered(1)
    expect(turns).toMatchObject([{ actor: guest, home: guest, answers: [403] }])
    expect(mail).toEqual([])
  })

  test('so does one whose note waited in the queue', async () => {
    const pause = await open()
    const busy = await claimAgentRunForSession(owner, bot)

    expect(await press(guest, pause._id, 'continue')).toBe(200)
    expect(turns).toEqual([])
    busy?.()
    await startQueuedTurn(owner, bot)
    await answered(1)
    expect(turns).toMatchObject([{ actor: guest, home: guest, answers: [403] }])
    expect(mail).toEqual([])
  })

  test('Reassign pressed by a teammate does too, on the Bot that takes the task', async () => {
    const pause = await open()

    expect(await press(guest, pause._id, 'reassign', { targetSessionId: other })).toBe(200)
    await answered(1)
    expect(turns).toMatchObject([{ actor: guest, home: guest, answers: [403] }])
    expect(mail).toEqual([])
  })

  test('the owner’s own Continue and Reassign keep the owner’s access', async () => {
    expect(await press(owner, (await open())._id, 'continue')).toBe(200)
    await answered(1)
    const pause = await open()

    expect(await press(owner, pause._id, 'reassign', { targetSessionId: other })).toBe(200)
    await answered(2)
    expect(turns).toMatchObject([
      { actor: owner, home: owner, answers: [200] },
      { actor: owner, home: owner, answers: [200] },
    ])
  })

  test('Cancel starts no turn', async () => {
    const cancel = spyOn(execution, 'cancelConversationRuntime').mockResolvedValue(undefined)

    try {
      expect(await press(guest, (await open())._id, 'cancel')).toBe(200)
      await startQueuedTurn(owner, bot)
      expect(turns).toEqual([])
    } finally {
      cancel.mockRestore()
    }
  })

  test('a teammate’s looping request pauses, says whose it was, and pauses again if it loops on', async () => {
    failing = true
    tries = 40
    await say(guest, 'read it')
    await answered(1)
    const first = await store.openPauseOfSession(bot)

    expect(first).toMatchObject({ askedByTeammate: true })
    expect(await press(owner, first!._id, 'continue')).toBe(200)
    await answered(2)
    const second = await store.openPauseOfSession(bot)

    expect(turns[1]!.text).toContain('came from a teammate')
    expect(turns[1]!.answers.length).toBeLessThan(tries)
    expect(second?.status).toBe('paused')
    expect(second?._id).not.toBe(first?._id)
  })
})
