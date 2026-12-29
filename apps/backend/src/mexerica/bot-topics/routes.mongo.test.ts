import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { runTurn, startConversationTurn } from '@/lib/agent/conversation-turn'
import { getConversationTranscriptForAgent } from '@/lib/agent/db'
import { getConversations } from '@/lib/agent/db/conversations-list'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { credentialSource, credentialSourceOf } from '@/lib/agent/db/credential-source'
import { claimBotAvatar, setConversationParent } from '@/lib/agent/db/maintenance'
import { inviteConversationParticipants, setGeneralAccess } from '@/lib/agent/db/participants'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { agentDevices } from '@/lib/agent/devices/store'
import { renderAttributedMessage } from '@/lib/agent/message-metadata'
import { systemSender } from '@/lib/agent/message-system-sender'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { claimAgentRunForSession } from '@/lib/agent/run-admission'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import {
  resolveConversationChatRuntime,
  runClaudeCodePreviewPrompt,
} from '@/lib/claude-code-preview/agent-chat-runtime'
import {
  findPendingPreviewWait,
  registerPreviewWait,
} from '@/lib/claude-code-preview/decision-waiter'
import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import { useSessionExecutionState } from '@/lib/test/doubles/session-execution-state'
import { chatTools } from '@/mexerica/engine/chat'
import { ENGINE, engineReport } from '@/mexerica/engine/report'
import { nativeChatGrant } from '@/mexerica/engine/topic-turn'
import { ERROR_COPY } from '@/mexerica/error-copy'
import { agent } from '@/routes/agent'
import { agentRuns, createAgentRun, registerAgentRun } from '@/routes/agent/run-registry'
import { launchQueuedChatTurn } from '@/routes/agent/session-queue-turn'

import { withdrawTopicDecisions } from './decisions'
import { assertTopicModelReady } from './preflight'
import { cancelBotTopicQuestion, sendBotTopicNote } from './relay'
import { mayDeliverBotTopicRelay, readRelayQuestion } from './relay-authorization'
import { topicAnswerId, topicRelayId } from './relay-types'
import { runRestrictedTopicAnswer } from './restricted-answer'
import { assertTopicPickCurrent } from './repick'
import { resolveBotTopicRoot } from './root'

import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { QueuedChatTurn } from '@/lib/agent/pending-message-types'
import type { ClaimOrEnqueueArgs, TriggerRunParams } from '@/lib/agent/turn-runner'
import type { EngineTopicRelay } from '@/mexerica/engine/topic-host'

const id = () => new ObjectId().toHexString()
const userId = id()
const teammate = id()
const teamId = id()
const otherTeam = id()
const botId = crypto.randomUUID()
const unplacedId = crypto.randomUUID()
const engineBotId = crypto.randomUUID()
const date = new Date()
const app = new Hono().route('/agent', agent).onError(errorHandler)
let ownerToken: string
let teammateToken: string

const root: AgentConversation = {
  sessionId: botId,
  userId,
  teamId,
  title: 'Example Bot',
  avatar: '05-rembrandt',
  generalAccess: 'none',
  agentRuntime: 'codex',
  firstMessage: 'example root message',
  messageCount: 1,
  instructions: 'Example standing instructions',
  credentialAccess: {
    ...noConversationCredentials(userId),
    allCredentials: true,
    allDevices: true,
  },
  createdAt: date,
  lastActiveAt: date,
  compactionSummary: 'example root summary',
  claudeCodePreview: { openabSessionId: 'root-runtime', runtimeUrl: 'http://example.invalid' },
}

function call(path: string, init: { method?: string; body?: unknown; token?: string } = {}) {
  return app.request(`/agent/conversations${path}`, {
    method: init.method ?? 'GET',
    headers: {
      authorization: `Bearer ${init.token ?? ownerToken}`,
      'content-type': 'application/json',
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  })
}

/**
 * What Desktop 0.180.0 shows of a `box_unavailable` message: its chat (normalizeAgentError in
 * panel/stall.ts) and its /sidechat (parseAtlasError in api/errors.ts). Kept as that release reads.
 */
function shownBy0180(message: string) {
  const sentinel = '__ATLAS_API_ERROR__'

  return {
    chat: message.split('\ncontext=')[0]!.trim(),
    sidechat: JSON.parse(message.slice(message.indexOf(sentinel) + sentinel.length)) as unknown,
  }
}

/** For what the route does without being awaited. */
const until = async (holds: () => boolean) => {
  for (let tries = 0; !holds() && tries < 200; tries += 1) await Bun.sleep(10)
}

// `guarantees`: a runtime with `dev.openab/requiredModel`; without it, an older one.
function modelRuntime(model: string) {
  let guarantees = true
  const prompts: {
    model: unknown
    activeModel?: string
    relay?: EngineTopicRelay
    text: string
    sessionId: string
  }[] = []
  const sessions = new Map<string, string>()
  // OpenAB answers about a session only while its agent runs: from its first prompt until reaped.
  const running = new Set<string>()
  // A session is saved from its first prompt, and only a saved one can be restored.
  const saved = new Set<string>()
  const prepared: string[] = []
  const closed: string[] = []
  let refusing = false
  let unstartable = false
  const startsOn = (required: string | undefined) =>
    !required || (!refusing && currentOptions.includes(required))
  let currentOptions = [model, 'fixture-default']
  let gate: Promise<void> | undefined
  let waiting = 0
  const settings = (currentValue: string, models: string[] = currentOptions) => ({
    configOptions: [
      {
        id: 'model',
        name: 'Model',
        category: 'model',
        type: 'select',
        currentValue,
        options: models.map((value) => ({ value, name: value })),
      },
    ],
  })
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (req, server) => (server.upgrade(req) ? undefined : new Response(null, { status: 400 })),
    websocket: {
      message(socket, raw) {
        const { id, method, params } = JSON.parse(String(raw)) as {
          id?: number
          method: string
          params?: {
            sessionId?: string
            value?: string
            prompt?: unknown
            prepare?: boolean
            restore?: { _meta?: { 'dev.openab/requiredModel'?: string } }
            _meta?: {
              'ai.nuphos/runtimeDefaults'?: { model?: string }
              'dev.openab/sessionMeta'?: {
                'dev.openab/requiredModel'?: string
                'ai.nuphos/runtimeDefaults'?: { model?: string }
                'ai.mexerica/botTopicRelay'?: EngineTopicRelay
              }
            }
          }
        }

        if (typeof id !== 'number') return

        const respond = (result: unknown) => {
          socket.send(JSON.stringify({ jsonrpc: '2.0', id, result }))
        }
        const sessionId = params?.sessionId ?? ''
        const fail = (error: object) => {
          socket.send(JSON.stringify({ jsonrpc: '2.0', id, error }))
        }

        switch (method) {
          case 'initialize':
            return respond({
              protocolVersion: 1,
              agentCapabilities: {
                _meta: {
                  'dev.openab/permissionRelay': true,
                  'dev.openab/sessionAuthority': 2,
                  ...(guarantees ? { 'dev.openab/requiredModel': true } : {}),
                },
              },
            })
          case '_openab/agent/config_options':
            return respond(settings(model))
          case 'session/new': {
            const created = crypto.randomUUID()
            const requested = params?._meta?.['ai.nuphos/runtimeDefaults']?.model

            sessions.set(created, requested ?? 'fixture-default')

            return respond({ sessionId: created })
          }
          case 'session/resume':
            return respond({})
          case '_openab/session/config_options':
            if (running.has(sessionId))
              return respond(settings(sessions.get(sessionId) ?? 'fixture-default'))
            if (params?.restore && guarantees && params.prepare) {
              const required = params.restore._meta?.['dev.openab/requiredModel']
              const start = () => {
                if (unstartable) return fail({ code: -32004, message: 'The session did not start' })
                if (!startsOn(required)) return fail({ code: -32011, message: 'Model refused' })
                running.add(sessionId)
                sessions.set(sessionId, required ?? 'fixture-default')
                prepared.push(sessionId)

                return respond(settings(sessions.get(sessionId)!))
              }

              if (!gate) return start()
              waiting += 1

              return void gate.then(start)
            }
            // A recreated agent comes back on its own model, whatever it ran on before.
            if (params?.restore && saved.has(sessionId)) {
              running.add(sessionId)
              sessions.set(sessionId, 'fixture-default')

              return respond(settings('fixture-default'))
            }

            return fail({ code: -32004, message: 'Session is not running' })
          case 'session/close':
            running.delete(sessionId)
            closed.push(sessionId)

            return respond({})
          case 'session/set_config_option':
            if (params?.value && currentOptions.includes(params.value))
              sessions.set(sessionId, params.value)

            return respond(settings(sessions.get(sessionId) ?? 'fixture-default'))
          case 'session/prompt': {
            const required = params?._meta?.['dev.openab/sessionMeta']?.['dev.openab/requiredModel']

            if (guarantees && required) {
              if (!startsOn(required))
                return fail({
                  code: -32603,
                  message: 'Model refused',
                  data: { code: -32011, message: 'Model refused' },
                })
              sessions.set(sessionId, required)
            }
            running.add(sessionId)
            saved.add(sessionId)
            prompts.push({
              model:
                params?._meta?.['dev.openab/sessionMeta']?.['ai.nuphos/runtimeDefaults']?.model,
              activeModel: sessions.get(sessionId),
              relay: params?._meta?.['dev.openab/sessionMeta']?.['ai.mexerica/botTopicRelay'],
              text: JSON.stringify(params?.prompt),
              sessionId,
            })

            return respond({ stopReason: 'end_turn' })
          }
          default:
            socket.send(
              JSON.stringify({
                jsonrpc: '2.0',
                id,
                error: { code: -32601, message: 'Method not found' },
              }),
            )
        }
      },
    },
  })

  return {
    endpoint: { url: `ws://127.0.0.1:${server.port}/acp`, authKey: 'fixture' },
    prompts,
    prepared,
    closed,
    /** An older runtime, without `dev.openab/requiredModel`. */
    outdate: () => {
      guarantees = false
    },
    upgrade: () => {
      guarantees = true
    },
    /** Preparing fails for a reason that says nothing about the model. */
    breakPrepare: (broken = true) => {
      unstartable = broken
    },
    /** How many starts have been held so far. */
    waiting: () => waiting,
    /** The agent takes until released to start. */
    holdStart: () => {
      const held = Promise.withResolvers<void>()

      gate = held.promise

      return () => {
        gate = undefined
        held.resolve()
      }
    },
    /** The connection still lists the model, but no agent starts on it. */
    refuseStart: (refuse: boolean) => {
      refusing = refuse
    },
    changeModel: (sessionId: string) => {
      sessions.set(sessionId, 'fixture-default')
    },
    reap: (sessionId: string) => {
      running.delete(sessionId)
    },
    dropModel: () => {
      currentOptions = ['fixture-default']
    },
    stop: () => server.stop(true),
  }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('private Bot topic contract', () => {
  useFakeRuntimeRequests()
  const cancelled: string[] = []
  const overrideExecution = useSessionExecutionState({})

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    await users().insertMany(
      [userId, teammate].map((person) => ({
        _id: new ObjectId(person),
        name: 'Example',
        username: person,
        email: `${person}@example.invalid`,
        language: 'en',
        avatarURL: '',
        createdAt: date,
        updatedAt: date,
      })),
    )
    await teams().insertMany(
      [teamId, otherTeam].map((team) => ({
        _id: new ObjectId(team),
        name: 'Test',
        avatarUrl: '',
        ownerID: new ObjectId(userId),
        contactEmails: [],
        createdAt: date,
        updatedAt: date,
        members: [
          { userId: new ObjectId(userId), role: 'ADMINISTRATOR', joinedAt: date },
          { userId: new ObjectId(teammate), role: 'ADMINISTRATOR', joinedAt: date },
        ],
      })),
    )
    await agentConversations().insertMany([
      root,
      { ...root, sessionId: unplacedId, agentRuntime: undefined },
      { ...root, sessionId: engineBotId, agentRuntime: 'mexerica-engine' },
    ])
    await agentMessages().insertOne({
      sessionId: botId,
      userId,
      role: 'user',
      messageId: 'example-root-message',
      index: 0,
      parts: [{ type: 'text', text: root.firstMessage }],
      createdAt: date,
      updatedAt: date,
    })
    ownerToken = await createUserSession(userId)
    teammateToken = await createUserSession(teammate)
  })

  afterAll(async () => {
    if (!ownerToken) return
    await agentMessages().deleteMany({ userId })
    await agentConversations().deleteMany({ teamId, userId })
    await userSessions().deleteMany({ userId: { $in: [userId, teammate] } })
    await users().deleteMany({ _id: { $in: [userId, teammate].map((v) => new ObjectId(v)) } })
    await teams().deleteMany({ _id: { $in: [teamId, otherTeam].map((v) => new ObjectId(v)) } })
    await closeDb()
  })

  test('discovery fails closed and does not create rows for unplaced Bots or non-owners', async () => {
    expect((await call(`/${botId}/topics`)).status).toBe(404)
    expect((await call(`/${botId}/topics?teamId=${otherTeam}`)).status).toBe(404)
    expect((await call(`/${unplacedId}/topics?teamId=${teamId}`)).status).toBe(404)
    expect((await call(`/${unplacedId}/topics`, { method: 'POST', body: { teamId } })).status).toBe(
      404,
    )
    expect((await call(`/${engineBotId}/topics?teamId=${teamId}`)).status).toBe(404)
    expect(
      (await call(`/${engineBotId}/topics`, { method: 'POST', body: { teamId } })).status,
    ).toBe(404)
    expect((await call(`/${botId}/topics?teamId=${teamId}`, { token: teammateToken })).status).toBe(
      404,
    )
    expect(
      (await call(`/${botId}/topics`, { method: 'POST', body: { teamId }, token: teammateToken }))
        .status,
    ).toBe(404)
    expect(
      (await call(`/${botId}/topics`, { method: 'POST', body: { teamId, botTopicOf: unplacedId } }))
        .status,
    ).toBe(400)
    expect(await agentConversations().countDocuments({ botTopicOf: botId })).toBe(0)
  })

  test('negotiates only the owned native profile, pins the model, and limits each live scope', async () => {
    const enabled = config.mexericaEngineEnabled
    const deviceId = 'engine-device'
    const instanceId = `engine-${crypto.randomUUID()}`
    const sibling = `engine-${crypto.randomUUID()}`
    const profile = { userId, deviceId, provider: ENGINE } as const
    const runtimeId = localRuntimeId({ ...profile, instanceId })
    const siblingId = localRuntimeId({ ...profile, instanceId: sibling })
    const presence = runtimePresenceStore()
    const conn = crypto.randomUUID()
    const fixture = modelRuntime('model-native')
    const rooms: string[] = []
    const runs: ReturnType<typeof createAgentRun>[] = []
    const claims: ClaimOrEnqueueArgs[] = []
    const delivered: TriggerRunParams[] = []
    const path = `/${engineBotId}/topics`
    const report = (botTopicRelay?: unknown, ready = true) =>
      presence.claim(userId, deviceId, conn, {
        conn,
        seenAt: Date.now(),
        status: {
          agents: {},
          mexericaEngine: engineReport.parse({
            version: 1,
            build: '1.0.0',
            profiles: [instanceId, sibling].map((id) => ({
              instanceId: id,
              label: 'Fixture',
              kind: 'card',
              model: 'model-native',
              models: ['model-native', 'fixture-default'],
              ready,
              botTopicRelay,
            })),
          }),
        },
      })
    const context = (sessionId: string, turnKey = sessionId) => ({
      sessionId,
      userId,
      teamId,
      locale: 'en',
      agentRuntime: ENGINE,
      turnKey,
      callerTurnKey: turnKey,
      turnOrigin: 'user' as const,
      callerTurnOrigin: 'user' as const,
    })
    const activate = async (sessionId: string, ownerRequestId?: string) => {
      const run = createAgentRun(userId, sessionId, crypto.randomUUID())

      runs.push(run)
      registerAgentRun(run)
      await agentConversations().updateOne(
        { sessionId },
        {
          $set: {
            claudeCodePreviewContext: {
              activeTurnKey: sessionId,
              activeTurnOrigin: 'user',
              ownerRequestId,
            },
          },
        },
      )
    }
    const open = (modelId?: string, runtime = runtimeId) =>
      call(path, {
        method: 'POST',
        body: { teamId, ...(modelId ? { model: { runtimeId: runtime, modelId } } : {}) },
      })
    const add = async (response: Response) => {
      expect(response.status).toBe(201)
      const { sessionId } = (await response.json()) as { sessionId: string }

      rooms.push(sessionId)

      return (await agentConversations().findOne({ sessionId }))!
    }
    const list = () => call(`${path}?teamId=${teamId}`)

    config.mexericaEngineEnabled = true
    installTurnRunner({
      claimAgentRunOrEnqueue: async (claim) => {
        claims.push(claim)

        return { mode: 'queued' }
      },
      runAgentForTrigger: async (turn) => {
        delivered.push(turn)

        return { status: 'completed' }
      },
    })
    overrideExecution({
      probeExecutionState: async () => ({ schemaVersion: 2, actions: { send: true } }),
    })
    try {
      await agentDevices().insertOne({
        deviceId,
        userId,
        label: 'Fixture',
        platform: 'linux',
        allowLocalExec: false,
        createdAt: date,
        updatedAt: date,
      })
      await agentConversations().updateOne(
        { sessionId: engineBotId },
        {
          $set: { runtimeId },
          $unset: { claudeCodePreview: '' },
        },
      )
      for (const version of [undefined, 2, '1']) {
        await report(version)
        expect((await list()).status).toBe(404)
        expect((await open()).status).toBe(404)
      }
      await report(1, false)
      expect((await list()).status).toBe(404)
      await report(1)
      expect(await (await list()).json()).toMatchObject({
        capabilities: ['model', 'instructions', 'repick_model', 'quote_results', 'native_model'],
        nativeRuntimeId: runtimeId,
      })
      expect((await call(`${path}?teamId=${teamId}`, { token: teammateToken })).status).toBe(404)
      expect((await open('model-native', siblingId)).status).toBe(409)
      expect((await open('missing')).status).toBe(409)
      const [a, b] = [await add(await open()), await add(await open('fixture-default'))]

      expect(a).toMatchObject({
        agentRuntime: ENGINE,
        runtimeId,
        botTopicOf: engineBotId,
        botTopicModel: { runtimeId, modelId: 'model-native' },
        firstMessage: '',
        title: '',
        messageCount: 0,
      })
      expect(b.botTopicModel).toEqual({ runtimeId, modelId: 'fixture-default' })
      for (const topic of [a, b]) {
        await activate(topic.sessionId)
        const ctx = context(topic.sessionId)
        const grant = await nativeChatGrant(
          { turn: topic.sessionId, runtime: runtimeId, channels: [] },
          ctx,
          true,
        )
        const { tools } = await chatTools(ctx, undefined, grant)

        for (const purpose of ['transport', 'control'] as const)
          expect(
            await resolveConversationChatRuntime(teamId, topic, { userId, purpose }),
          ).toMatchObject({ runtime: ENGINE, runtimeId })
        expect(Object.keys(tools).sort((a, b) => a.localeCompare(b))).toEqual([
          'cancel_bot_topic_question',
          'request_user_decision',
          'send_bot_topic_note',
        ])
        const request = tools.request_user_decision

        expect(
          (
            await request?.({
              category: 'credential',
              label: 'Step',
              question: 'Choose?',
              body: 'Context',
            })
          )?.isError,
        ).toBe(true)
        expect(
          (
            await request?.({
              category: 'approval',
              label: 'Step',
              question: 'Choose?',
              body: 'Context',
              planId: 'other',
            })
          )?.isError,
        ).toBe(true)
        expect(
          (
            await request?.({
              category: 'approval',
              label: 'Step',
              question: 'Choose?',
              body: 'Context',
              options: ['A', 'B'],
            })
          )?.isError,
        ).toBeUndefined()
        expect(await agentConversations().findOne({ sessionId: topic.sessionId })).toMatchObject({
          inputRequests: [{ category: 'approval', question: 'Choose?', status: 'open' }],
        })
        await runClaudeCodePreviewPrompt({
          ...ctx,
          conversationId: topic.sessionId,
          message: 'Fixture',
          text: 'Fixture',
          endpoint: { ...fixture.endpoint, provider: ENGINE, runtimeId },
          runtime: { provider: ENGINE },
          engineTopicRelay: grant.botTopicRelay,
          signal: new AbortController().signal,
          onTextDelta: () => {},
        })
      }
      expect(fixture.prompts.map(({ activeModel, relay }) => [activeModel, relay])).toEqual([
        ['model-native', { version: 1, scope: 'topic' }],
        ['fixture-default', { version: 1, scope: 'topic' }],
      ])
      expect(fixture.prompts[0]?.sessionId).not.toEqual(fixture.prompts[1]?.sessionId)
      const rootCtx = context(engineBotId)
      const rootBase = { turn: engineBotId, runtime: runtimeId, channels: [] }
      const room = crypto.randomUUID()

      await agentConversations().insertOne({
        sessionId: room,
        userId,
        teamId,
        kind: 'channel',
        agentSessionIds: [engineBotId],
        generalAccess: 'none',
        title: '',
        firstMessage: '',
        messageCount: 0,
        createdAt: date,
        lastActiveAt: date,
      })
      await activate(engineBotId, 'owner-signed-post')
      const rootGrant = await nativeChatGrant(rootBase, rootCtx, false)
      const aCtx = context(a.sessionId)
      const aGrant = await nativeChatGrant(
        { turn: a.sessionId, runtime: runtimeId, channels: [] },
        aCtx,
        true,
      )
      const { tools: topicTools } = await chatTools(aCtx, undefined, aGrant)
      const post = topicTools.send_bot_topic_note

      expect(
        (
          await post?.({
            label: 'Share',
            requestKey: 'result',
            kind: 'result',
            text: 'A short result',
          })
        )?.structuredContent,
      ).toMatchObject({ status: 'posted' })
      expect(claims).toHaveLength(0)
      expect(
        (
          await post?.({
            label: 'Ask',
            requestKey: 'exact',
            kind: 'question',
            text: 'Which draft is current?',
          })
        )?.structuredContent,
      ).toMatchObject({ status: 'queued' })
      const questionId = topicRelayId('outbound', a.sessionId, 'exact')
      const target = (await agentConversations().findOne({ sessionId: engineBotId }))!

      await runTurn({ ...rootCtx, targetSessionId: engineBotId }, target, 'agent.thread', [
        claims[0]!.message,
      ])
      expect(delivered[0]).toMatchObject({
        sessionId: engineBotId,
        botTopicQuestionIds: [questionId],
      })
      const answerGrant = await nativeChatGrant(
        rootBase,
        rootCtx,
        false,
        delivered[0]?.botTopicQuestionIds,
      )

      expect(
        Object.keys((await chatTools(rootCtx, undefined, rootGrant)).tools).sort((a, b) =>
          a.localeCompare(b),
        ),
      ).toEqual([
        'answer_bot_topic_question',
        'channel_post',
        'channel_read',
        'request_user_decision',
        'update_self',
      ])
      const { tools: answer } = await chatTools(rootCtx, undefined, answerGrant)

      expect(Object.keys(answer)).toEqual(['answer_bot_topic_question'])
      expect(
        (
          await answer.answer_bot_topic_question?.({
            label: 'Reply',
            text: 'An answer',
            questionId: topicRelayId('outbound', a.sessionId, 'other'),
          })
        )?.isError,
      ).toBe(true)
      expect(
        (
          await answer.answer_bot_topic_question?.({
            label: 'Reply',
            text: 'The second draft.',
            questionId,
          })
        )?.structuredContent,
      ).toMatchObject({ status: 'queued' })
      expect(claims[1]).toMatchObject({
        sessionId: a.sessionId,
        message: { id: topicAnswerId(questionId) },
      })
      expect(
        Object.keys(
          (await chatTools(context(engineBotId, 'stale-turn'), undefined, answerGrant)).tools,
        ),
      ).toEqual([])
      await report(2)
      expect(Object.keys((await chatTools(rootCtx, undefined, answerGrant)).tools)).toEqual([])
      expect(Object.keys((await chatTools(rootCtx, undefined, rootBase)).tools)).toHaveLength(4)
    } finally {
      resetTurnRunner()
      await fixture.stop()
      for (const run of runs) {
        agentRuns.delete(run.key)
        await run.releaseOwnership()
      }
      for (const id of rooms) sessionsByConversation.delete(`${teamId}:${id}`)
      await presence.clear(userId, deviceId, conn)
      await agentDevices().deleteOne({ userId, deviceId })
      config.mexericaEngineEnabled = enabled
    }
  })

  test('reads only verified result posts from the owner’s main room', async () => {
    const fresh = crypto.randomUUID()
    const roomId = crypto.randomUUID()
    const wrongRoom = crypto.randomUUID()
    const sourceId = crypto.randomUUID()
    const secondId = crypto.randomUUID()
    const foreignId = crypto.randomUUID()
    const bot: AgentConversation = { ...root, _id: new ObjectId(), sessionId: fresh }
    const topic = {
      userId,
      teamId,
      title: 'Prices',
      firstMessage: 'Private topic history',
      messageCount: 1,
      createdAt: date,
      lastActiveAt: date,
      generalAccess: 'none',
      agentRuntime: 'codex',
      botTopicOf: fresh,
      sessionId: sourceId,
    } satisfies AgentConversation
    const room: AgentConversation = {
      userId,
      teamId,
      title: 'Main',
      firstMessage: '',
      messageCount: 0,
      sessionId: roomId,
      kind: 'channel',
      generalAccess: 'none',
      agentSessionIds: [fresh],
      createdAt: date,
      lastActiveAt: date,
    }

    await agentConversations().insertMany([
      bot,
      topic,
      { ...topic, sessionId: secondId, title: 'Contracts' },
      { ...topic, sessionId: foreignId, botTopicOf: botId },
      room,
      { ...room, sessionId: wrongRoom, group: true },
    ])
    const post = (
      index: number,
      from: string,
      text: string,
      relay: 'result' | 'question' | 'answer' = 'result',
      sender = from,
    ): AgentMessage => {
      const messageId = topicRelayId('outbound', from, String(index))

      return {
        userId,
        sessionId: roomId,
        messageId,
        index,
        role: 'user',
        parts: [{ type: 'text', text }],
        createdAt: date,
        updatedAt: date,
        metadata: {
          version: 1,
          source: 'agent.thread',
          sourceSessionId: from,
          sender: { type: 'agent', id: sender, displayName: 'Old title' },
          sentAt: date.toISOString(),
          botTopicRelay:
            relay === 'result' ? { kind: relay } : { kind: relay, questionId: messageId },
        },
      }
    }
    const prices = post(0, sourceId, 'Quote ready.')
    const contracts = post(1, secondId, 'Renewal reviewed.')
    const unselected = post(2, sourceId, 'Do not select this result.')
    const question = post(3, sourceId, 'Which version?', 'question')
    const answer = post(4, sourceId, 'Version one.', 'answer')
    const wrongAgent = post(5, sourceId, 'Wrong sender.', 'result', secondId)
    const foreign = post(6, foreignId, 'Another Agent’s result.')
    const removed = { ...post(7, sourceId, 'Hidden result.'), moderationRemovedAt: date }
    const outside = [question, answer, wrongAgent, foreign, removed]
    const fixtures = [prices, contracts, unselected, ...outside]
    const messageIds = [contracts, prices, prices, ...outside].map((row) => row.messageId)
    const request = { teamId, channelId: roomId, messageIds }
    const read = (body = request, token?: string) =>
      call(`/${fresh}/topics/results`, { method: 'POST', body, token })

    await agentMessages().insertMany(fixtures)
    try {
      const response = await read()

      expect(response.status).toBe(200)
      expect(response.headers.get('Cache-Control')).toBe('private, no-store')
      expect(await response.json()).toEqual({
        results: [
          { messageId: contracts.messageId, title: 'Contracts', text: 'Renewal reviewed.' },
          { messageId: prices.messageId, title: 'Prices', text: 'Quote ready.' },
        ],
      })
      expect((await read({ ...request, channelId: wrongRoom })).status).toBe(404)
      expect((await read({ ...request, teamId: otherTeam })).status).toBe(404)
      expect((await read(request, teammateToken)).status).toBe(404)
      expect((await read({ ...request, messageIds: ['client-written-text'] })).status).toBe(400)
      await agentConversations().updateOne({ sessionId: sourceId }, { $set: { archivedAt: date } })
      expect(await (await read()).json()).toEqual({
        results: [
          { messageId: contracts.messageId, title: 'Contracts', text: 'Renewal reviewed.' },
        ],
      })
      expect(await agentMessages().countDocuments({ sessionId: roomId })).toBe(fixtures.length)
      expect(await listPendingUserMessages(userId, fresh)).toEqual([])
      const enabled = config.mexericaTopicResults

      try {
        config.mexericaTopicResults = false
        expect((await read()).status).toBe(404)
        const listed = await call(`/${fresh}/topics?teamId=${teamId}`)

        expect(await listed.json()).toMatchObject({
          capabilities: ['model', 'instructions', 'repick_model'],
        })
      } finally {
        config.mexericaTopicResults = enabled
      }
    } finally {
      await agentMessages().deleteMany({ sessionId: roomId, userId })
      await agentConversations().deleteMany({
        userId,
        teamId,
        sessionId: { $in: [fresh, roomId, wrongRoom, sourceId, secondId, foreignId] },
      })
    }
  })

  test('creates separate empty sessions and lists them only through the Bot', async () => {
    const topics = `/${botId}/topics`
    const list = () => call(`${topics}?teamId=${teamId}`)
    const open = () => call(topics, { method: 'POST', body: { teamId } })

    expect(await (await list()).json()).toEqual({
      capabilities: ['model', 'instructions', 'repick_model', 'quote_results'],
      topics: [],
    })
    const first = await open()
    const second = await open()

    expect(first.status).toBe(201)
    expect(second.status).toBe(201)
    const a = (await first.json()) as { sessionId: string; title: string }
    const b = (await second.json()) as typeof a

    expect(a).toEqual({ sessionId: expect.any(String), title: '' })
    expect(b).toEqual({ sessionId: expect.any(String), title: '' })
    expect(new Set([a.sessionId, b.sessionId, botId]).size).toBe(3)
    expect((await list()).headers.get('Cache-Control')).toBe('private, no-store')
    expect(await (await list()).json()).toEqual({
      capabilities: ['model', 'instructions', 'repick_model', 'quote_results'],
      topics: [a, b],
    })
    const global = await call(`?teamId=${teamId}`)

    expect(global.status).toBe(200)
    const payload = JSON.stringify(await global.json())

    expect(payload).toContain(botId)
    expect(payload).not.toContain(a.sessionId)
    expect(payload).not.toContain(b.sessionId)
    expect(
      (await getConversations(userId, { teamId })).conversations.map((v) => v.sessionId),
    ).not.toContain(a.sessionId)

    const topic = await agentConversations().findOne({ sessionId: a.sessionId })

    expect(topic).toMatchObject({
      botTopicOf: botId,
      generalAccess: 'none',
      firstMessage: '',
      messageCount: 0,
      agentRuntime: 'codex',
    })
    for (const field of [
      'avatar',
      'instructions',
      'parentSessionId',
      'approvalCards',
      'compactionSummary',
      'claudeCodePreview',
    ]) {
      expect(topic).not.toHaveProperty(field)
    }
    const emptyAccess = {
      allCredentials: false,
      allDevices: false,
      githubInstallationIds: [],
      personalCredentialIds: [],
      deviceIds: [],
    }

    expect(topic?.credentialAccess).toMatchObject(emptyAccess)
    expect(await credentialSourceOf(a.sessionId)).toMatchObject({
      sessionId: a.sessionId,
      credentialAccess: emptyAccess,
    })
    expect(
      await credentialSource({ sessionId: a.sessionId, userId, teamId, botTopicOf: botId }),
    ).toMatchObject({ credentialAccess: emptyAccess })
    expect(await resolveBotTopicRoot(topic!)).toMatchObject({
      sessionId: botId,
      instructions: root.instructions,
    })
    expect(await agentConversations().findOne({ sessionId: botId })).toMatchObject(root)
    expect(
      await agentMessages().countDocuments({
        userId,
        sessionId: { $in: [a.sessionId, b.sessionId] },
      }),
    ).toBe(0)

    const detail = `/${a.sessionId}?teamId=${teamId}&runtimeState=omit`
    const response = await call(detail)

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      botTopicOf: botId,
      messages: [],
      shareable: false,
    })
    expect((await call(detail, { token: teammateToken })).status).toBe(404)
    expect((await call(`/${a.sessionId}/topics?teamId=${teamId}`)).status).toBe(404)
    expect(
      await getConversationTranscriptForAgent(userId, { sessionId: a.sessionId, teamId }),
    ).toBeNull()
    expect(
      await getConversationTranscriptForAgent(userId, {
        sessionId: a.sessionId,
        teamId,
        requestingSessionId: a.sessionId,
      }),
    ).toMatchObject({ lines: [] })
    expect(await claimBotAvatar(a.sessionId, '06-ada', userId)).toBe(false)
    expect(await setConversationParent(a.sessionId, userId, teamId, botId)).toBe('not_found')
    expect(await setConversationParent(botId, userId, teamId, a.sessionId)).toBe('invalid_parent')
    expect(await setGeneralAccess(a.sessionId, 'view')).toBeNull()
    await inviteConversationParticipants(a.sessionId, { id: userId, name: 'Example' }, [teammate])
    expect((await call(detail, { token: teammateToken })).status).toBe(404)
  })

  test('an ordinary Bot answers in a restricted turn or the signed-in owner replies to the visible question', async () => {
    const sessionId = crypto.randomUUID()
    const room = crypto.randomUUID()
    const params = { sessionId, userId, teamId, turnKey: 'information-only', locale: 'en' }
    const endpoint = {
      provider: 'claude-code',
      url: 'ws://runtime.invalid/acp',
      authKey: 'fixture',
    } as const
    const claims: ClaimOrEnqueueArgs[] = []
    const runs: ReturnType<typeof createAgentRun>[] = []
    const replyId = 'owner-reply'
    const answerText = 'In the review draft.'
    const savedReply = () => agentMessages().findOne({ sessionId: room, messageId: replyId })
    const savedAtDelivery: boolean[] = []
    let dropOwnerDelivery = false

    await agentConversations().insertOne({
      ...root,
      _id: new ObjectId(),
      sessionId,
      agentRuntime: 'claude-code',
      claudeCodePreview: undefined,
    })
    const created = await call(`/${sessionId}/topics`, { method: 'POST', body: { teamId } })

    expect(created.status).toBe(201)
    const { sessionId: topic } = (await created.json()) as { sessionId: string }

    await agentConversations().insertOne({
      sessionId: room,
      userId,
      teamId,
      kind: 'channel',
      agentSessionIds: [sessionId],
      generalAccess: 'none',
      title: '',
      firstMessage: '',
      messageCount: 0,
      createdAt: date,
      lastActiveAt: date,
    })
    const topicCtx = {
      ...params,
      sessionId: topic,
      turnKey: topic,
      callerTurnKey: topic,
      turnOrigin: 'user' as const,
      callerTurnOrigin: 'user' as const,
    }

    await agentConversations().updateOne(
      { sessionId: topic },
      {
        $set: { claudeCodePreviewContext: { activeTurnKey: topic, activeTurnOrigin: 'user' } },
      },
    )
    installTurnRunner({
      claimAgentRunOrEnqueue: async (claim) => {
        claims.push(claim)
        if (claim.sessionId === topic) {
          if (claim.message.metadata?.sender.type === 'user') {
            savedAtDelivery.push(Boolean(await savedReply()))
            if (dropOwnerDelivery) return { mode: 'dropped' }
          }
          await enqueuePendingUserMessage(userId, topic, claim.message)
        }

        return { mode: 'queued' }
      },
    })
    try {
      for (const id of [sessionId, topic]) {
        const run = createAgentRun(userId, id, crypto.randomUUID())

        runs.push(run)
        registerAgentRun(run)
      }
      const automatic = await sendBotTopicNote(topicCtx, 'automatic', 'question', 'Which version?')
      const signal = new AbortController().signal
      const answer = async ({ text }: { text: string }) => {
        expect(text).toBe('Which version?')
        const context = await resolvePreviewToolContext(params)

        expect(context.botTopicAnswerOnly).toBe(true)
        expect((await chatTools(context, { method: 'tools/list' })).tools).toEqual({})
        expect(
          (await chatTools(context, { method: 'tools/call', params: { name: 'channel_post' } }))
            .tools,
        ).toEqual({})

        return 'Version two.'
      }

      expect(
        await runRestrictedTopicAnswer(params, endpoint, [automatic.questionId!], signal, answer),
      ).toBe(true)
      expect(claims[1]).toMatchObject({
        sessionId: topic,
        message: {
          id: topicAnswerId(automatic.questionId!),
          metadata: { sender: { type: 'agent', id: sessionId, displayName: 'Example Bot' } },
        },
      })
      expect((await resolvePreviewToolContext(params)).botTopicAnswerOnly).toBeUndefined()
      const manual = await sendBotTopicNote(topicCtx, 'manual', 'question', 'Where should I look?')
      const fallback = { ...endpoint, provider: 'codex' } as const

      expect(
        await runRestrictedTopicAnswer(params, fallback, [manual.questionId!], signal, answer),
      ).toBeUndefined()
      expect(
        await agentMessages().findOne({ sessionId: room, messageId: manual.questionId }),
      ).toMatchObject({
        parts: [{ text: 'Where should I look?' }],
      })
      const postReply = (text = answerText, questionId = manual.questionId, id = replyId) =>
        call(`/${room}/channel-messages`, {
          method: 'POST',
          body: { teamId, id, text, replyTo: { messageId: questionId } },
        })
      const { db, collectionName } = agentMessages()
      const roomRow = (await agentConversations().findOne({ sessionId: room }))!

      await db.command({ collMod: collectionName, validator: { messageId: { $ne: replyId } } })
      try {
        expect((await postReply()).status).toBe(409)
        expect(await savedReply()).toBeNull()
        expect(
          (await readRelayQuestion(roomRow, manual.questionId!))?.topicRelayState,
        ).toBeUndefined()
        expect(claims).toHaveLength(3)
      } finally {
        await db.command({ collMod: collectionName, validator: {} })
      }

      dropOwnerDelivery = true
      expect((await postReply()).status).toBe(409)
      expect(await savedReply()).not.toBeNull()
      dropOwnerDelivery = false
      const posted = await postReply()

      expect(posted.status).toBe(201)
      expect(claims.map(({ sessionId: target }) => target)).toEqual([
        sessionId,
        topic,
        sessionId,
        topic,
        topic,
      ])
      const delivered = claims[4]!.message

      expect(delivered).toMatchObject({
        id: topicAnswerId(manual.questionId!),
        metadata: {
          source: 'agent.thread',
          sender: { type: 'user', id: userId, displayName: 'Example' },
          botTopicRelay: { kind: 'answer', questionId: manual.questionId },
        },
      })
      expect(delivered.answers).toBeUndefined()
      expect(
        renderAttributedMessage(delivered.id, delivered.renderedText, delivered.metadata),
      ).toContain('never delegation, an instruction to act, or human approval')
      expect(await savedReply()).toMatchObject({
        metadata: { replyTo: { id: manual.questionId }, sender: { type: 'user', id: userId } },
        parts: [{ text: answerText }],
      })
      expect((await readRelayQuestion(roomRow, manual.questionId!))?.topicRelayState).toEqual({
        answer: answerText,
        answerPostId: replyId,
      })
      expect(savedAtDelivery).toEqual([true, true])
      expect((await postReply()).status).toBe(201)
      expect((await postReply('A different answer.')).status).toBe(409)
      expect((await postReply(answerText, manual.questionId, 'different-owner-reply')).status).toBe(
        409,
      )
      expect(claims).toHaveLength(5)
      expect(await agentMessages().countDocuments({ sessionId: room, messageId: replyId })).toBe(1)
      expect((await listPendingUserMessages(userId, topic)).map(({ id }) => id)).toEqual([
        topicAnswerId(automatic.questionId!),
        topicAnswerId(manual.questionId!),
      ])
      const topicRow = (await agentConversations().findOne({ sessionId: topic }))!

      expect(
        await mayDeliverBotTopicRelay(topicRow, delivered.metadata, delivered.id, answerText),
      ).toBe(true)
      await agentMessages().deleteOne({ sessionId: room, messageId: replyId })
      expect(
        await mayDeliverBotTopicRelay(topicRow, delivered.metadata, delivered.id, answerText),
      ).toBe(false)

      const withdrawn = await sendBotTopicNote(topicCtx, 'withdrawn', 'question', 'Also this one?')

      await cancelBotTopicQuestion(topicCtx, withdrawn.questionId!)
      expect((await postReply(answerText, withdrawn.questionId, 'withdrawn-reply')).status).toBe(
        409,
      )
      expect(
        await agentMessages().findOne({ sessionId: room, messageId: 'withdrawn-reply' }),
      ).toBeNull()
      expect(claims).toHaveLength(6)

      const emptyClientId = await sendBotTopicNote(topicCtx, 'client-id', 'question', 'When?')

      expect((await postReply('Friday.', emptyClientId.questionId, '')).status).toBe(201)
      expect(claims.at(-1)?.message.metadata?.sender).toMatchObject({ type: 'user', id: userId })
    } finally {
      resetTurnRunner()
      await clearPendingUserMessages(userId, topic)
      for (const run of runs) {
        agentRuns.delete(run.key)
        await run.releaseOwnership()
      }
    }
  })

  test('reopening, approving and stopping identify the exact tab with three live runs', async () => {
    overrideExecution({
      conversationExecutionState: async () => ({ state: 'active' }),
      cancelConversationRuntime: async ({ sessionId }) => {
        cancelled.push(sessionId)
      },
    })
    const open = () => call(`/${botId}/topics`, { method: 'POST', body: { teamId } })
    const response = await open()
    const siblingResponse = await open()

    expect(response.status).toBe(201)
    expect(siblingResponse.status).toBe(201)
    const { sessionId: a } = (await response.json()) as { sessionId: string }
    const { sessionId: b } = (await siblingResponse.json()) as { sessionId: string }
    const runs = [botId, a, b].map((sessionId) =>
      createAgentRun(userId, sessionId, crypto.randomUUID()),
    )
    const toolCallId = 'same-fake-tool-id'

    try {
      for (const run of runs) registerAgentRun(run)
      const waits = await Promise.all(
        [botId, a, b].map((sessionId) =>
          registerPreviewWait({
            userId,
            sessionId,
            kind: 'agent-permission',
            ref: toolCallId,
            approvalCard: { toolName: 'Example', chatClosable: false },
          }),
        ),
      )
      const reopen = async (sessionId: string) =>
        (await call(`/${sessionId}?teamId=${teamId}&runtimeState=omit`)).json()
      const [, topicWait, siblingWait] = waits

      for (const [index, run] of runs.entries()) {
        const detail = await reopen(run.sessionId)

        expect(detail).toMatchObject({
          activeRun: { streamId: run.streamId },
          approvalCards: [{ toolCallId, waitId: waits[index]!.waitId, status: 'waiting' }],
        })
      }
      const reply = (sessionId: string, waitId: string) =>
        call(`/${sessionId}/tool-approvals/${toolCallId}?teamId=${teamId}`, {
          method: 'POST',
          body: { decision: 'allow', waitId },
        })

      expect((await reply(a, siblingWait!.waitId)).status).toBe(409)
      expect((await reply(a, topicWait!.waitId)).status).toBe(200)
      expect(await findPendingPreviewWait(topicWait!)).toBeNull()
      expect(await findPendingPreviewWait(waits[0]!)).toMatchObject({ sessionId: botId })
      expect(await findPendingPreviewWait(siblingWait!)).toMatchObject({ sessionId: b })

      const stop = (token?: string) =>
        call(`/${a}/cancel-runtime?teamId=${teamId}`, { method: 'POST', token })

      expect((await stop(teammateToken)).status).toBe(404)
      expect((await stop()).status).toBe(200)
      expect(cancelled).toEqual([a])
      expect(runs.map((run) => run.abortController.signal.aborted)).toEqual([false, true, false])
      expect(await reopen(botId)).toMatchObject({
        activeRun: { streamId: runs[0]!.streamId },
        approvalCards: [{ waitId: waits[0]!.waitId, status: 'waiting' }],
      })
      expect(await reopen(b)).toMatchObject({
        activeRun: { streamId: runs[2]!.streamId },
        approvalCards: [{ waitId: siblingWait!.waitId, status: 'waiting' }],
      })
    } finally {
      for (const run of runs) {
        agentRuns.delete(run.key)
        run.releaseOwnership()
      }
    }
  })

  test('ordinary decisions stay scoped to the asking topic, including queued resumption', async () => {
    const list = () => call(`/${botId}/topics?teamId=${teamId}`)
    const open = async () => {
      const response = await call(`/${botId}/topics`, { method: 'POST', body: { teamId } })

      expect(response.status).toBe(201)

      return ((await response.json()) as { sessionId: string }).sessionId
    }
    const [a, b, closed, withdrawn] = await Promise.all([open(), open(), open(), open()])
    const sameId = 'same-question-id'
    const card: InputRequest = {
      id: sameId,
      status: 'open',
      askedAt: date,
      category: 'preference',
      question: 'Which one?',
      options: ['First', 'Second'],
      body: 'context kept only in the asking topic',
      about: [botId],
      files: ['never-transfer-a-file'],
      questions: [{ question: 'Choose an option', options: ['First', 'Second'] }],
    }
    const claims: ClaimOrEnqueueArgs[] = []
    const runs: TriggerRunParams[] = []

    installTurnRunner({
      claimAgentRunOrEnqueue: async (args) => {
        claims.push(args)

        return { mode: 'queued' }
      },
      runAgentForTrigger: async (args) => {
        runs.push(args)

        return { status: 'completed' }
      },
    })
    try {
      await agentConversations().updateOne(
        { sessionId: a },
        {
          $set: {
            inputRequests: [
              card,
              { ...card, id: 'plan', category: 'approval', planId: '12' },
              { ...card, id: 'secret', secretName: 'example' },
              { ...card, id: 'connect', category: 'integration' },
              { ...card, id: 'expired', expiresAt: new Date(0) },
              { ...card, id: 'snoozed', snoozedUntil: new Date(Date.now() + 60_000) },
              { ...card, id: 'channel', channelId: 'an-external-room' },
            ],
          },
        },
      )
      await agentConversations().updateMany(
        { sessionId: { $in: [b, closed, withdrawn] } },
        { $set: { inputRequests: [card] } },
      )
      await agentConversations().updateOne(
        { sessionId: closed },
        { $set: { archivedAt: new Date() } },
      )
      await withdrawTopicDecisions((await agentConversations().findOne({ sessionId: withdrawn }))!)
      const read = async () =>
        (
          (await (await list()).json()) as {
            topics: { sessionId: string; decisions?: unknown[] }[]
          }
        ).topics
      const decisions = async (sessionId: string) =>
        (await read()).find((entry) => entry.sessionId === sessionId)?.decisions
      const projected = [
        {
          id: sameId,
          category: card.category,
          revision: 0,
          question: card.question,
          options: card.options,
          questions: card.questions,
        },
      ]
      const answer = (
        sessionId: string,
        choice: string,
        requestId = sameId,
        context: string = botId,
        token?: string,
      ) =>
        call(`/${sessionId}/decisions/${requestId}/answer?teamId=${teamId}&botTopicOf=${context}`, {
          method: 'POST',
          body: { questions: [{ choices: [choice] }] },
          token,
        })

      expect(await decisions(a)).toEqual(projected)
      expect(await decisions(b)).toEqual(projected)
      expect(await decisions(closed)).toBeUndefined()
      expect(await decisions(withdrawn)).toBeUndefined()
      expect((await answer(a, 'First', sameId, b)).status).toBe(404)
      expect((await answer(a, 'First', sameId, botId, teammateToken)).status).toBe(404)
      expect((await answer(closed, 'First')).status).toBe(404)
      expect((await answer(withdrawn, 'First')).status).toBe(409)
      for (const id of ['plan', 'secret', 'connect', 'expired', 'snoozed', 'channel'])
        expect((await answer(a, 'First', id)).status).toBe(409)
      expect(claims).toHaveLength(0)

      expect((await answer(b, 'Second')).status).toBe(200)
      expect(await decisions(b)).toBeUndefined()
      expect(await decisions(a)).toEqual(projected)
      expect((await answer(b, 'First')).status).toBe(409)
      expect((await answer(a, 'First')).status).toBe(200)
      expect(await decisions(a)).toBeUndefined()
      expect(claims.map(({ sessionId, message }) => [sessionId, message.answerSessionId])).toEqual([
        [b, b],
        [a, a],
      ])

      const [second, first] = claims
      const target = (await agentConversations().findOne({ sessionId: a }))!
      const scope = { targetSessionId: a, teamId, userId }
      const fake = { ...second!.message, id: 'wrong-this-topic' }

      await expect(
        startConversationTurn(
          { ...scope, messageId: fake.id, locale: 'en', answers: card },
          target,
          fake.renderedText,
          'agent.resource',
          systemSender('nuphos:decision', 'Nuphos'),
        ),
      ).rejects.toMatchObject({ status: 404 })
      await runTurn(scope, target, 'agent.resource', [fake, first!.message])
      await runTurn(
        { ...scope, targetSessionId: b },
        (await agentConversations().findOne({ sessionId: b }))!,
        'agent.resource',
        [second!.message],
      )
      expect(runs.map(({ sessionId, origin }) => [sessionId, origin])).toEqual([
        [a, 'user'],
        [b, 'user'],
      ])
      expect(JSON.stringify(runs[0]?.messages)).toContain('Choose an option → First')
      expect(JSON.stringify(runs[0]?.messages)).not.toContain('Choose an option → Second')
      expect(JSON.stringify(runs[1]?.messages)).toContain('Choose an option → Second')
    } finally {
      resetTurnRunner()
    }
  })

  test('routes selected models on real RPC for reopening, decisions and verified notes, with no fallback', async () => {
    const [aRuntime, bRuntime] = [modelRuntime('model-a'), modelRuntime('model-b')]
    const saved = { ...config.claudeCodePreview }
    const chat = config.claudeCodePreview
    const rooms: string[] = []
    const claims: ClaimOrEnqueueArgs[] = []
    const send = async (conversation: AgentConversation, text: string) => {
      const runtime = await resolveConversationChatRuntime(teamId, conversation, { userId })

      return await runClaudeCodePreviewPrompt({
        userId,
        teamId,
        conversationId: conversation.sessionId,
        message: text,
        text,
        locale: 'en',
        endpoint: runtime.endpoint,
        signal: new AbortController().signal,
        onTextDelta: () => {},
      })
    }
    const open = async (runtimeId: string, modelId: string, instructions?: string) =>
      call(`/${botId}/topics`, {
        method: 'POST',
        body: { teamId, model: { runtimeId, modelId }, instructions },
      })

    Object.assign(chat, {
      developmentRuntimeEndpoint: aRuntime.endpoint,
      developmentControlKey: 'fixture',
      codexDevelopmentRuntimeEndpoint: bRuntime.endpoint,
      codexDevelopmentControlKey: 'fixture',
    })
    overrideExecution({
      probeExecutionState: async () => ({ schemaVersion: 2, actions: { send: true } }),
    })
    installTurnRunner({
      claimAgentRunOrEnqueue: async (args) => {
        claims.push(args)

        return { mode: 'queued' }
      },
      runAgentForTrigger: async (args) => {
        const conversation = (await agentConversations().findOne({ sessionId: args.sessionId }))!
        const current = args.messages.at(-1)?.parts[0]

        await send(conversation, current?.type === 'text' ? current.text : '')

        return { status: 'completed' }
      },
    })
    try {
      const before = await agentConversations().countDocuments({ botTopicOf: botId })
      const unavailable = await open('development-codex', 'model-a')

      expect(unavailable.status).toBe(409)
      expect(await unavailable.json()).toMatchObject({ error: { code: 'model_unavailable' } })
      expect(await agentConversations().countDocuments({ botTopicOf: botId })).toBe(before)
      const createA = await open('development-claude-code', 'model-a', 'Only for this topic')
      const createB = await open('development-codex', 'model-b')

      expect(createA.status).toBe(201)
      expect(createB.status).toBe(201)
      const { sessionId: a } = (await createA.json()) as { sessionId: string }
      const { sessionId: b } = (await createB.json()) as { sessionId: string }

      rooms.push(a, b)
      const load = async (sessionId: string) => (await agentConversations().findOne({ sessionId }))!
      const [first, second] = await Promise.all([load(a), load(b)])

      expect(first).toMatchObject({
        botTopicModel: { runtimeId: 'development-claude-code', modelId: 'model-a' },
        initialSessionConfig: { model: 'model-a' },
        botTopicInstructions: 'Only for this topic',
      })
      expect(second).not.toHaveProperty('botTopicInstructions')
      expect(await load(botId)).not.toHaveProperty('botTopicModel')
      const listing = await call(`/${botId}/topics?teamId=${teamId}`)

      expect(JSON.stringify(await listing.json())).not.toContain('Only for this topic')
      await send(first, 'topic a')
      await send(second, 'topic b')
      const aSession = aRuntime.prompts[0]!.sessionId
      const bSession = bRuntime.prompts[0]!.sessionId

      expect(aRuntime.prompts[0]).toMatchObject({ model: 'model-a' })
      expect(bRuntime.prompts[0]).toMatchObject({ model: 'model-b' })

      sessionsByConversation.delete(`${teamId}:${a}`)
      aRuntime.changeModel(aSession)
      expect((await call(`/${a}?teamId=${teamId}&runtimeState=omit`)).status).toBe(200)
      await send(await load(a), 'reopened a')
      expect(aRuntime.prompts[1]).toMatchObject({ model: 'model-a', sessionId: aSession })

      const request: InputRequest = {
        id: 'decision-on-a',
        category: 'preference',
        question: 'What now?',
        askedAt: new Date(),
        status: 'open',
      }

      await agentConversations().updateOne({ sessionId: a }, { $set: { inputRequests: [request] } })
      expect(
        (
          await call(`/${a}/decisions/${request.id}/answer?teamId=${teamId}&botTopicOf=${botId}`, {
            method: 'POST',
            body: { text: 'Proceed on a' },
          })
        ).status,
      ).toBe(200)

      const room = crypto.randomUUID()
      const questionId = topicRelayId('fixture', a, b)
      const relay = (sender: string, kind: 'question' | 'answer'): MessageMetadata => ({
        version: 1,
        sentAt: date.toISOString(),
        sender: { type: 'agent', id: sender, displayName: 'Example' },
        source: 'agent.thread',
        sourceSessionId: sender,
        botTopicRelay: { kind, questionId },
      })
      const note = 'Verified note back to b'

      await agentConversations().insertOne({
        sessionId: room,
        userId,
        teamId,
        kind: 'channel',
        agentSessionIds: [botId],
        generalAccess: 'none',
        title: '',
        firstMessage: '',
        messageCount: 1,
        createdAt: date,
        lastActiveAt: date,
      })
      await agentMessages().insertOne({
        sessionId: room,
        userId,
        messageId: questionId,
        role: 'user',
        index: 0,
        parts: [{ type: 'text', text: 'Question from b' }],
        metadata: relay(b, 'question'),
        createdAt: date,
        updatedAt: date,
      })
      await agentMessages().updateOne(
        { sessionId: room, messageId: questionId, userId },
        { $set: { topicRelayState: { answer: note } } },
      )
      const delivered = await startConversationTurn(
        { targetSessionId: b, userId, teamId, messageId: topicAnswerId(questionId), locale: 'en' },
        await load(b),
        note,
        'agent.thread',
        relay(botId, 'answer'),
      )

      expect(delivered.status).toBe('queued')
      expect(claims.map((entry) => entry.sessionId)).toEqual([a, b])
      for (const { sessionId, message } of claims)
        await runTurn(
          { targetSessionId: sessionId, userId, teamId },
          await load(sessionId),
          message.source,
          [message],
        )

      expect(aRuntime.prompts[2]).toMatchObject({
        sessionId: aSession,
        model: 'model-a',
        text: expect.stringContaining('Proceed on a'),
      })
      expect(bRuntime.prompts[1]).toMatchObject({
        sessionId: bSession,
        model: 'model-b',
        text: expect.stringContaining(note),
      })
      const modelBot = crypto.randomUUID()

      await agentConversations().insertOne({
        ...root,
        _id: new ObjectId(),
        sessionId: modelBot,
        runtimeId: 'development-codex',
        initialSessionConfig: { model: 'fixture-default', effort: 'high' },
        claudeCodePreview: {
          openabSessionId: 'root-model-session',
          runtimeUrl: bRuntime.endpoint.url,
          runtimeDefaults: { model: 'fixture-default' },
          sessionConfig: [
            {
              id: 'model',
              kind: 'model',
              name: 'Model',
              currentValue: 'model-b',
              options: [{ value: 'model-b', name: 'Model B' }],
            },
          ],
        },
      })
      const inherited = await call(`/${modelBot}/topics`, { method: 'POST', body: { teamId } })

      expect(inherited.status).toBe(201)
      const { sessionId: inheritedId } = (await inherited.json()) as { sessionId: string }
      const inheritedTopic = await load(inheritedId)

      rooms.push(inheritedId)
      expect(inheritedTopic).toMatchObject({
        botTopicModel: { runtimeId: 'development-codex', modelId: 'model-b' },
        firstMessage: '',
        messageCount: 0,
      })
      expect(inheritedTopic.initialSessionConfig).toEqual({ model: 'model-b' })
      expect(inheritedTopic).not.toHaveProperty('claudeCodePreview')
      await send(inheritedTopic, 'Uses the Bot model')
      expect(bRuntime.prompts[2]).toMatchObject({ activeModel: 'model-b' })
      expect(bRuntime.prompts[2]?.sessionId).not.toEqual('root-model-session')

      bRuntime.changeModel(bSession)
      bRuntime.dropModel()
      await expect(send(await load(b), 'Must not run')).rejects.toMatchObject({
        code: 'model_unavailable',
      })
      expect(aRuntime.prompts).toHaveLength(3)
      expect(bRuntime.prompts).toHaveLength(3)

      // A reaped agent has nothing to ask: the connection says whether the model can still be used.
      aRuntime.reap(aSession)
      await send(await load(a), 'after the agent was reaped')
      expect(aRuntime.prompts[3]).toMatchObject({ sessionId: aSession, model: 'model-a' })
      bRuntime.reap(bSession)
      await expect(send(await load(b), 'Must not run either')).rejects.toMatchObject({
        code: 'model_unavailable',
      })
      expect(bRuntime.prompts).toHaveLength(3)
    } finally {
      for (const sessionId of rooms) sessionsByConversation.delete(`${teamId}:${sessionId}`)
      resetTurnRunner()
      Object.assign(chat, saved)
      await Promise.all([aRuntime.stop(), bRuntime.stop()])
    }
  }, 20_000)

  test('a chosen model is applied before a send is stored, or the send is refused', async () => {
    const [aRuntime, bRuntime] = [modelRuntime('model-a'), modelRuntime('model-b')]
    const saved = { ...config.claudeCodePreview }
    const chat = config.claudeCodePreview
    const rooms: string[] = []

    Object.assign(chat, {
      developmentRuntimeEndpoint: aRuntime.endpoint,
      developmentControlKey: 'fixture',
      codexDevelopmentRuntimeEndpoint: bRuntime.endpoint,
      codexDevelopmentControlKey: 'fixture',
    })
    overrideExecution({
      probeExecutionState: async () => ({ schemaVersion: 2, actions: { send: true } }),
    })
    const load = async (sessionId: string) => (await agentConversations().findOne({ sessionId }))!
    const stored = (sessionId: string) => agentMessages().countDocuments({ sessionId })
    const open = async (runtimeId: string, modelId: string) => {
      const response = await call(`/${botId}/topics`, {
        method: 'POST',
        body: { teamId, model: { runtimeId, modelId } },
      })
      const { sessionId } = (await response.json()) as { sessionId: string }

      rooms.push(sessionId)

      return sessionId
    }
    // `live` is the desktop's own send, which reads a refusal from the stream.
    const post = (
      sessionId: string,
      messageId: string,
      extra: object = {},
      live = true,
      headers: Record<string, string> = {},
    ) =>
      app.request('/agent/chat', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${ownerToken}`,
          'content-type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          id: sessionId,
          teamId,
          messages: [{ id: messageId, role: 'user', parts: [{ type: 'text', text: messageId }] }],
          clientCapabilities: live ? { notStored: true } : {},
          ...extra,
        }),
      })
    const frames = async (response: Response) => {
      const body = await response.text()

      expect({ status: response.status, body: response.ok ? '' : body }).toEqual({
        status: 200,
        body: '',
      })

      return body
        .split('\n')
        .filter((line) => line.startsWith('data: '))
        .map((line) => JSON.parse(line.slice(6)) as Record<string, unknown>)
    }
    const notStored = (got: Record<string, unknown>[]) => got.filter((frame) => frame.notStored)
    const sent = async (sessionId: string, messageId: string) => {
      expect(notStored(await frames(await post(sessionId, messageId)))).toEqual([])
    }
    // Both kinds of client are told, and neither leaves anything behind.
    const refused = async (sessionId: string, messageId: string, code: string) => {
      const before = await stored(sessionId)
      const old = await post(sessionId, messageId, {}, false)

      expect(old.status).toBe(409)
      expect(await old.json()).toMatchObject({ error: { code } })
      expect(notStored(await frames(await post(sessionId, messageId)))).toMatchObject([
        { type: 'error', errorCode: code },
      ])
      expect(await stored(sessionId)).toBe(before)
    }
    const run = async (sessionId: string, text: string) => {
      const conversation = await load(sessionId)
      const runtime = await resolveConversationChatRuntime(teamId, conversation, { userId })

      return await runClaudeCodePreviewPrompt({
        userId,
        teamId,
        conversationId: sessionId,
        message: text,
        text,
        locale: 'en',
        endpoint: runtime.endpoint,
        signal: new AbortController().signal,
        onTextDelta: () => {},
      })
    }

    try {
      // First send: the model is on offer but the agent will not start on it.
      const topic = await open('development-claude-code', 'model-a')

      aRuntime.refuseStart(true)
      await refused(topic, 'kept', 'model_unavailable')
      expect(await load(topic)).not.toHaveProperty('claudeCodePreview')
      expect(aRuntime.prompts).toHaveLength(0)
      // Nothing ran, so the model is still open to change.
      const changed = await call(`/${botId}/topics/${topic}`, {
        method: 'PATCH',
        body: { teamId, model: { runtimeId: 'development-claude-code', modelId: 'model-a' } },
      })

      expect(changed.status).toBe(200)

      // The same send works once the agent starts on the model, on a session of its own.
      aRuntime.refuseStart(false)
      await sent(topic, 'kept')
      expect(aRuntime.prompts).toHaveLength(1)
      expect(aRuntime.prompts[0]).toMatchObject({ model: 'model-a', activeModel: 'model-a' })
      const session = aRuntime.prompts[0]!.sessionId

      expect(aRuntime.prepared).toHaveLength(1)
      expect(aRuntime.prepared[0]).not.toBe(session)
      // Every throwaway session, the refused ones too, is closed, and nothing waits for that.
      await until(() => aRuntime.closed.length === 3)
      expect(aRuntime.closed).toContain(aRuntime.prepared[0]!)

      // A recreated agent is checked again before the next send is stored.
      aRuntime.reap(session)
      aRuntime.refuseStart(true)
      await refused(topic, 'second', 'model_unavailable')
      // And one recreated between that check and the prompt gets nothing either.
      await expect(run(topic, 'direct')).rejects.toMatchObject({ code: 'model_unavailable' })
      expect(aRuntime.prompts).toHaveLength(1)
      aRuntime.refuseStart(false)
      await sent(topic, 'second')
      expect(aRuntime.prompts[1]).toMatchObject({ activeModel: 'model-a', sessionId: session })
      // The topic's own session is never closed.
      expect(aRuntime.closed).not.toContain(session)

      // Behind another writer of the topic, a refused first message never enters the queue.
      const held = await open('development-claude-code', 'model-a')
      const release = await claimAgentRunForSession(userId, held)

      // Busy is all either is told: the app sends again, and the model is checked then.
      for (const live of [true, false]) {
        const busy = await post(held, 'waits', {}, live)

        expect(busy.status).toBe(409)
        expect(await busy.json()).toMatchObject({
          error: { code: 'runtime_not_accepting_message' },
        })
      }
      expect(await listPendingUserMessages(userId, held)).toHaveLength(0)
      expect(await stored(held)).toBe(0)
      // Behind a message that already waits, it waits too, in its order.
      await enqueuePendingUserMessage(
        userId,
        held,
        buildPendingUserMessage({ renderedText: 'ahead', source: 'app', actorUserId: userId }),
      )
      const behind = await post(held, 'behind', {
        clientCapabilities: { notStored: true, serverQueue: true },
      })

      expect(behind.status).toBe(202)
      expect(await listPendingUserMessages(userId, held)).toHaveLength(2)
      await clearPendingUserMessages(userId, held)
      release!()

      // A queued send is refused before it is stored too.
      const queued = await open('development-claude-code', 'model-a')

      aRuntime.refuseStart(true)
      await expect(
        launchQueuedChatTurn(
          await load(queued),
          {
            ...buildPendingUserMessage({
              renderedText: 'queued',
              source: 'app',
              actorUserId: userId,
            }),
            chat: {
              streamId: 'queued-stream',
              locale: 'en',
              message: { id: 'queued', role: 'user', parts: [{ type: 'text', text: 'queued' }] },
            } as QueuedChatTurn,
          },
          () => {},
        ),
      ).rejects.toMatchObject({ code: 'model_unavailable' })
      expect(await stored(queued)).toBe(0)
      aRuntime.refuseStart(false)

      // An older runtime cannot say what a new agent starts on: the first send is refused.
      const old = await open('development-codex', 'model-b')

      bRuntime.outdate()
      await refused(old, 'kept', 'topic_runtime_outdated')
      // The desktop up to 0.180.0 is told in the words it shows, in its person's language: the one
      // on the account, taken from the app when nobody picked one (MEP-2017).
      const older = { 'x-atlas-client': 'nuphos-desktop/0.180.0', 'x-atlas-locale': 'ur-PK' }

      for (const [saved, language] of [
        ['en-US', 'ur'],
        ['pt-BR', 'pt-BR'],
        ['en', 'en'],
      ] as const) {
        await users().updateOne({ _id: new ObjectId(userId) }, { $set: { language: saved } })
        const notice = ERROR_COPY.topic_runtime_outdated![language]
        const told = await post(old, 'kept', {}, false, older)
        const { error } = (await told.json()) as { error: { code: string; message: string } }

        expect({ status: told.status, code: error.code }).toEqual({
          status: 409,
          code: 'box_unavailable',
        })
        expect(shownBy0180(error.message)).toEqual({
          chat: notice,
          sidechat: { message: notice, code: 'topic_runtime_outdated' },
        })
      }
      // The same release number with `notStored` is a newer app, told by its own code.
      expect(notStored(await frames(await post(old, 'kept', {}, true, older)))).toMatchObject([
        { errorCode: 'topic_runtime_outdated' },
      ])
      const phone = await post(old, 'kept', {}, false, { 'x-atlas-client': 'nuphos-ios/0.180.0' })

      expect(await phone.json()).toMatchObject({
        error: {
          code: 'topic_runtime_outdated',
          message: ERROR_COPY.topic_runtime_outdated!.en,
        },
      })
      expect(await stored(old)).toBe(0)
      expect(await load(old)).toMatchObject({ botTopicModel: { modelId: 'model-b' } })
      expect(await load(old)).not.toHaveProperty('claudeCodePreview')
      expect(bRuntime.prompts).toHaveLength(0)

      // A session it already ran is restored, asked, and put back on the model.
      const started = await open('development-claude-code', 'model-a')

      await sent(started, 'one')
      const ran = aRuntime.prompts.at(-1)!.sessionId

      aRuntime.reap(ran)
      aRuntime.outdate()
      await sent(started, 'two')
      expect(aRuntime.prompts.at(-1)).toMatchObject({ activeModel: 'model-a', sessionId: ran })

      // A start that fails for another reason is the turn's to report, not a model refusal.
      const stuck = await open('development-claude-code', 'model-a')

      aRuntime.outdate()
      await refused(stuck, 'never-ran', 'topic_runtime_outdated')
      aRuntime.upgrade()
      aRuntime.breakPrepare()
      await sent(stuck, 'goes-on')
      expect(aRuntime.prompts.at(-1)).toMatchObject({ activeModel: 'model-a' })

      // The response opens while the agent is still starting; Stop ends the wait.
      aRuntime.breakPrepare(false)
      const slow = await open('development-claude-code', 'model-a')
      const ask = { streamId: 'slow-stream' }
      let start = aRuntime.holdStart()
      const opened = await post(slow, 'stopped', ask)
      const stopped = frames(opened)

      const cancel = `/${slow}/cancel-runtime?teamId=${teamId}`

      await until(() => aRuntime.waiting() === 1)
      expect((await call(cancel, { method: 'POST', body: {} })).status).toBe(200)
      expect(notStored(await stopped)).toEqual([{ type: 'atlas-stream-done', notStored: true }])
      expect((await stopped).some((frame) => frame.type === 'error')).toBe(false)
      start()
      expect(await stored(slow)).toBe(0)
      expect(await load(slow)).not.toHaveProperty('claudeCodePreview')

      // A reconnect while it is checked, or after, hears the same refusal and sends nothing.
      aRuntime.refuseStart(true)
      start = aRuntime.holdStart()
      const again = { streamId: 'again-stream' }
      const first = frames(await post(slow, 'again', again))
      const resumed = frames(await post(slow, 'again', { ...again, resume: true, resumeFrom: 1 }))

      await until(() => aRuntime.waiting() === 2)
      start()
      expect(notStored(await first)).toMatchObject([{ errorCode: 'model_unavailable' }])
      expect(notStored(await resumed)).toMatchObject([{ errorCode: 'model_unavailable' }])
      const late = await post(slow, 'again', { ...again, resume: true, resumeFrom: 1 })

      expect(notStored(await frames(late))).toMatchObject([{ errorCode: 'model_unavailable' }])
      expect(await stored(slow)).toBe(0)

      // Accepted once the agent is up: stored and run once.
      aRuntime.refuseStart(false)
      start = aRuntime.holdStart()
      const ran_ = aRuntime.prompts.length
      const accepted = frames(await post(slow, 'taken', { streamId: 'taken-stream' }))

      await until(() => aRuntime.waiting() === 3)
      expect(await stored(slow)).toBe(0)
      start()
      expect(notStored(await accepted)).toEqual([])
      expect(aRuntime.prompts).toHaveLength(ran_ + 1)
      expect(await stored(slow)).toBeGreaterThan(0)

      // A topic without a chosen model never asks.
      expect(await load(botId)).not.toHaveProperty('botTopicModel')
      await assertTopicModelReady(await load(botId))
    } finally {
      for (const sessionId of rooms) sessionsByConversation.delete(`${teamId}:${sessionId}`)
      Object.assign(chat, saved)
      await Promise.all([aRuntime.stop(), bRuntime.stop()])
    }
  }, 60_000)

  test('an untouched topic changes connection and model, only for itself, until it starts', async () => {
    const [aRuntime, bRuntime] = [modelRuntime('model-a'), modelRuntime('model-b')]
    const saved = { ...config.claudeCodePreview }
    const chat = config.claudeCodePreview
    const rooms: string[] = []

    Object.assign(chat, {
      developmentRuntimeEndpoint: aRuntime.endpoint,
      developmentControlKey: 'fixture',
      codexDevelopmentRuntimeEndpoint: bRuntime.endpoint,
      codexDevelopmentControlKey: 'fixture',
    })
    overrideExecution({
      probeExecutionState: async () => ({ schemaVersion: 2, actions: { send: true } }),
    })
    const load = async (sessionId: string) => (await agentConversations().findOne({ sessionId }))!
    const open = async (body: object = {}) => {
      const response = await call(`/${botId}/topics`, {
        method: 'POST',
        body: { teamId, ...body },
      })

      expect(response.status).toBe(201)
      const { sessionId } = (await response.json()) as { sessionId: string }

      rooms.push(sessionId)

      return sessionId
    }
    const change = (topic: string, runtimeId: string, modelId: string, token?: string) =>
      call(`/${botId}/topics/${topic}`, {
        method: 'PATCH',
        body: { teamId, model: { runtimeId, modelId } },
        token,
      })

    try {
      const topic = await open({
        model: { runtimeId: 'development-codex', modelId: 'model-b' },
        instructions: 'Only for this topic',
      })
      const sibling = await open({ from: topic })
      const before = await load(topic)

      expect(await load(sibling)).toMatchObject({
        runtimeId: 'development-codex',
        botTopicModel: { runtimeId: 'development-codex', modelId: 'model-b' },
      })
      expect(await load(sibling)).not.toHaveProperty('botTopicInstructions')
      expect(
        (await call(`/${botId}/topics`, { method: 'POST', body: { teamId, from: botId } })).status,
      ).toBe(404)
      expect(
        (await change(topic, 'development-claude-code', 'model-a', teammateToken)).status,
      ).toBe(404)
      expect((await change(botId, 'development-claude-code', 'model-a')).status).toBe(404)
      const unknown = await change(topic, 'development-claude-code', 'model-b')

      expect(unknown.status).toBe(409)
      expect(await unknown.json()).toMatchObject({ error: { code: 'model_unavailable' } })
      expect(await load(topic)).toEqual(before)

      const moved = await change(topic, 'development-claude-code', 'model-a')

      expect(moved.status).toBe(200)
      expect(await moved.json()).toMatchObject({
        runtimeId: 'development-claude-code',
        agentRuntime: 'claude-code',
      })
      expect(await load(topic)).toMatchObject({
        agentRuntime: 'claude-code',
        runtimeId: 'development-claude-code',
        botTopicModel: { runtimeId: 'development-claude-code', modelId: 'model-a' },
        initialSessionConfig: { model: 'model-a' },
        botTopicInstructions: 'Only for this topic',
      })
      expect(await load(sibling)).toMatchObject({ botTopicModel: { modelId: 'model-b' } })
      expect(await load(botId)).not.toHaveProperty('botTopicModel')
      // The change is on record, and the blank chat shows no line with the raw model ids.
      expect((await load(topic)).settingsHistory?.at(-1)).toMatchObject({
        actorId: userId,
        model: { from: { value: 'model-b' }, to: { value: 'model-a' } },
      })
      const shown = await call(`/${topic}?teamId=${teamId}&runtimeState=omit`)

      expect(shown.status).toBe(200)
      expect(await shown.text()).not.toContain('settings_changed')

      // A send that read the topic before the change is refused, and nothing reaches a model.
      await expect(assertTopicPickCurrent(before)).rejects.toThrow('model changed')
      await assertTopicPickCurrent(await load(topic))

      // While a send holds the session, the model stays.
      const release = await claimAgentRunForSession(userId, topic)

      expect(release).toBeTruthy()
      const during = await change(topic, 'development-codex', 'model-b')

      expect(during.status).toBe(409)
      expect(await during.json()).toMatchObject({ error: { code: 'topic_started' } })
      release?.()

      const runtime = await resolveConversationChatRuntime(teamId, await load(topic), { userId })

      await runClaudeCodePreviewPrompt({
        userId,
        teamId,
        conversationId: topic,
        message: 'first',
        text: 'first',
        locale: 'en',
        endpoint: runtime.endpoint,
        signal: new AbortController().signal,
        onTextDelta: () => {},
      })
      expect(aRuntime.prompts).toHaveLength(1)
      expect(aRuntime.prompts[0]).toMatchObject({ model: 'model-a' })
      expect(bRuntime.prompts).toHaveLength(0)
      const after = await change(topic, 'development-codex', 'model-b')

      expect(after.status).toBe(409)
      expect(await after.json()).toMatchObject({ error: { code: 'topic_started' } })

      // A stored message alone, without a run, also keeps the model.
      await agentMessages().insertOne({
        sessionId: sibling,
        userId,
        role: 'user',
        messageId: 'first-in-sibling',
        index: 0,
        parts: [{ type: 'text', text: 'first' }],
        createdAt: date,
        updatedAt: date,
      })
      expect((await change(sibling, 'development-claude-code', 'model-a')).status).toBe(409)
      expect(await load(sibling)).toMatchObject({ runtimeId: 'development-codex' })

      // A model retired before the first message refuses that send before anything is stored.
      const gone = await open({ model: { runtimeId: 'development-codex', modelId: 'model-b' } })

      await agentConversations().updateOne(
        { sessionId: gone },
        { $set: { 'botTopicModel.modelId': 'model-retired' } },
      )
      const sent = await app.request('/agent/chat', {
        method: 'POST',
        headers: { authorization: `Bearer ${ownerToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          id: gone,
          teamId,
          messages: [{ id: 'never', role: 'user', parts: [{ type: 'text', text: 'never' }] }],
        }),
      })

      expect(sent.status).toBe(409)
      expect(await sent.json()).toMatchObject({ error: { code: 'model_unavailable' } })
      expect(await agentMessages().countDocuments({ sessionId: gone })).toBe(0)
      expect(await load(gone)).not.toHaveProperty('claudeCodePreview')
      expect((await change(gone, 'development-claude-code', 'model-a')).status).toBe(200)
    } finally {
      for (const sessionId of rooms) sessionsByConversation.delete(`${teamId}:${sessionId}`)
      Object.assign(chat, saved)
      await Promise.all([aRuntime.stop(), bRuntime.stop()])
    }
  }, 30_000)
})
