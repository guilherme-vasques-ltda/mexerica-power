import { afterAll, beforeEach, expect, test } from 'bun:test'

import { buildPendingUserMessage, enqueuePendingUserMessage } from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import { installQueuedTurnStarter } from '@/lib/agent/session-released'
import { useTurnRunner } from '@/lib/agent/turn-runner-testing'
import { AppError } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useBoxWake } from '@/lib/test/doubles/box-wake'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'

import { registry, sessionsByConversation } from './agent-chat-registry'
import { openConversationSession, runClaudeCodePreviewPrompt } from './agent-chat-runtime'

import type { AgentConversation, BackgroundWorkLoss } from '@/lib/agent/db'
import type { ConversationPreviewAttachment } from '@/lib/agent/db/shared'
import type { ServerWebSocket } from 'bun'

type Frame = { id?: number; method?: string; params?: Record<string, unknown> }

/** A runtime over a real WebSocket. `on` runs as it takes a call, before the answer. */
const calls: string[] = []
const prompted: string[] = []
const sockets = new Set<ServerWebSocket<unknown>>()
let on: Record<string, () => unknown> = {}
let alive = true
let busyPrompts = 0
const gateway = Bun.serve({
  port: 0,
  fetch: (req, server) => (server.upgrade(req) ? undefined : new Response(null, { status: 400 })),
  websocket: {
    open(ws) {
      sockets.add(ws)
    },
    close(ws) {
      sockets.delete(ws)
    },
    async message(ws, raw) {
      const frame = JSON.parse(String(raw)) as Frame
      const method = (frame.method ?? '').replace('_openab/', '')
      const answer = (body: Record<string, unknown>) => {
        ws.send(JSON.stringify({ jsonrpc: '2.0', id: frame.id, ...body }))
      }

      if (typeof frame.id !== 'number') return
      // The settings are read back in the background once a prompt ends.
      if (!['initialize', 'session/config_options'].includes(method)) calls.push(method)
      await on[method]?.()
      if (method === 'initialize')
        return answer({
          result: {
            protocolVersion: 1,
            agentCapabilities: {
              _meta: { 'dev.openab/permissionRelay': true, 'dev.openab/sessionAuthority': 2 },
            },
          },
        })
      if (method === 'session/new')
        return answer({ result: { sessionId: `sess_${crypto.randomUUID()}` } })
      if (method === 'session/resume')
        return answer({ result: { _meta: { 'dev.openab/sessionAlive': alive } } })
      if (method === 'session/state')
        return answer({
          result: {
            schemaVersion: 2,
            epoch: 'runtime',
            revision: 1,
            state: 'dormant',
            phase: 'dormant',
            label: 'Ready',
            tools: [],
            actions: { send: true, cancel: false, steer: false },
          },
        })
      if (method !== 'session/prompt')
        return answer({ error: { code: -32601, message: 'Method not found' } })
      if (busyPrompts > 0) {
        busyPrompts--

        return answer({ error: { code: -32001, message: 'Session busy' } })
      }
      prompted.push(JSON.stringify(frame.params?.prompt))
      answer({ result: { stopReason: 'end_turn' } })
    },
  },
})

/** Drops every connection, and returns once this side has seen it. */
const drop = async () => {
  for (const ws of sockets) ws.close()
  await Bun.sleep(20)
}
let dropAt: string | undefined
const reached = async (moment: string) => {
  if (dropAt !== moment) return
  dropAt = undefined
  await drop()
}

const SESSION = 'first-message'
const endpoint = {
  url: `ws://127.0.0.1:${String(gateway.port)}/acp`,
  authKey: 'fixture',
  provider: 'opencode' as const,
}
let stored: ConversationPreviewAttachment | null = null
let workLost: BackgroundWorkLoss | null = null
let access: () => unknown = () => {}
let accessChecks = 0
let routeUrl = endpoint.url

useRedis({ withRedis: (async () => null) as never, claimRun: async () => true })
useIdentity({ signNuphosToken: () => 'test-token' })
useBoxWake({ wakeOfflineBox: async () => false })
useDb({ db: () => ({ collection: () => ({ findOne: async () => null }) }) })
useConversationChatRoute({
  resolveConversationChatRuntime: async () => {
    accessChecks++
    await reached('during the access check')
    access()

    return { endpoint: { ...endpoint, url: routeUrl } } as never
  },
})
const conversation = () =>
  ({
    sessionId: SESSION,
    userId: 'owner',
    teamId: 'team',
    firstMessage: 'Hello',
    messageCount: 0,
    ...(stored ? { claudeCodePreview: stored } : {}),
  }) as AgentConversation

useAgentDb({
  agentMessages: () => ({ findOne: async () => null, find: () => ({ toArray: async () => [] }) }),
  getConversationBySessionId: async () => conversation(),
  getConversationWithMessages: async () => ({ conversation: conversation(), messages: [] }),
  getConversationPreviewAttachment: async () => stored,
  setConversationPreviewAttachment: async (_id: string, _team: string, next) => {
    stored = next
    await reached('as the session is created')
  },
  isConversationArchived: async () => false,
  consumeConversationRetracted: async () => false,
  consumeConversationWorkLost: async () => {
    const mark = workLost

    workLost = null

    return mark
  },
  markConversationWorkLost: async (_id: string, _team: string, reason) => {
    workLost = reason
  },
})

const forget = () => {
  sessionsByConversation.get(`team:${SESSION}`)?.stopObserving?.()
  sessionsByConversation.delete(`team:${SESSION}`)
}

beforeEach(async () => {
  forget()
  stored = null
  workLost = null
  on = {}
  dropAt = undefined
  access = () => {}
  routeUrl = endpoint.url
  alive = true
  busyPrompts = 0
  // Up already, as for a person whose computer is online.
  await registry.acquire('team', endpoint)
  calls.length = 0
  prompted.length = 0
  accessChecks = 0
})
afterAll(async () => {
  forget()
  await gateway.stop(true)
})

const send = (args: Partial<Parameters<typeof runClaudeCodePreviewPrompt>[0]> = {}) =>
  runClaudeCodePreviewPrompt({
    teamId: 'team',
    conversationId: SESSION,
    userId: 'owner',
    locale: 'en-US',
    message: '',
    text: 'Hello',
    endpoint,
    signal: new AbortController().signal,
    onTextDelta: () => {},
    ...args,
  })

installQueuedTurnStarter(startQueuedTurn)
useTurnRunner({
  hasActiveAgentRunForSession: async () => false,
  claimAgentRunForSession: async () => () => {},
  runAgentForTrigger: async (args) => {
    const last = args.messages.at(-1)?.parts[0]

    await send({ text: last?.type === 'text' ? last.text : '' })

    return { status: 'completed', finishReason: 'stop' }
  },
})

test('the first message prompts the session it created without asking about it', async () => {
  expect(await send()).toMatchObject({ stopReason: 'end_turn' })
  expect(calls).toEqual(['session/new', 'session/prompt'])
  expect(accessChecks).toBe(1)

  // The next one may find it busy, so it asks.
  calls.length = 0
  await send()
  expect(calls).toEqual(['session/state', 'session/prompt'])
})

test('a resumed session whose agent is gone is still asked about', async () => {
  stored = { openabSessionId: 'sess_old', runtimeUrl: endpoint.url }
  alive = false
  await send({ freshSessionMessage: () => 'history' })
  expect(calls).toEqual(['session/state', 'session/resume', 'session/prompt'])
  expect(prompted[0]).toContain('history')
})

test('a session another caller was creating is still asked about', async () => {
  const other = openConversationSession(
    'team',
    SESSION,
    'owner',
    'en-US',
    endpoint,
    [],
    undefined,
    undefined,
  )

  await Promise.all([other, send()])
  expect(calls).toEqual(['session/new', 'session/state', 'session/prompt'])
})

test('access removed while the session is being created sends no prompt', async () => {
  on['session/new'] = () => {
    access = () => {
      throw new AppError(404, 'runtime_not_found', 'No longer available to you.')
    }
  }
  await expect(send()).rejects.toThrow('No longer available to you.')
  expect(calls).toEqual(['session/new'])
})

test('a runtime that moved while the session was being created sends no prompt', async () => {
  on['session/new'] = () => {
    routeUrl = 'ws://127.0.0.1:1/moved'
  }
  await expect(send()).rejects.toThrow('not accepting messages')
  expect(calls).toEqual(['session/new'])
})

test('a first prompt refused as busy leaves one queued message, answered once', async () => {
  busyPrompts = 1
  await enqueuePendingUserMessage(
    'owner',
    SESSION,
    buildPendingUserMessage({ renderedText: 'Hi', source: 'agent.thread', actorUserId: 'owner' }),
  )
  await startQueuedTurn('owner', SESSION).catch(() => {})
  expect(prompted).toEqual([])
  expect(await listPendingUserMessages('owner', SESSION)).toHaveLength(1)

  await startQueuedTurn('owner', SESSION)
  expect(prompted).toHaveLength(1)
  expect(await listPendingUserMessages('owner', SESSION)).toEqual([])
})

// Nothing was sent yet, so the turn reconnects and goes through, as when it asked every time.
for (const moment of [
  'as the session is created',
  'during the access check',
  'while the prompt is prepared',
])
  test(`a connection lost ${moment} is replaced before the first prompt`, async () => {
    dropAt = moment
    const personalMemory = async () => {
      await reached('while the prompt is prepared')

      return undefined
    }

    expect(await send({ personalMemory })).toMatchObject({ stopReason: 'end_turn' })
    expect(dropAt).toBeUndefined()
    expect(calls.at(-1)).toBe('session/prompt')
    expect(prompted).toHaveLength(1)
  })

test('a reconnection that loses access sends no prompt', async () => {
  await expect(
    send({
      personalMemory: async () => {
        access = () => {
          throw new AppError(404, 'runtime_not_found', 'No longer available to you.')
        }
        await drop()

        return undefined
      },
    }),
  ).rejects.toThrow('No longer available to you.')
  expect(calls).not.toContain('session/prompt')
})

test('a connection lost once the prompt was written never sends it again', async () => {
  on['session/prompt'] = drop
  await expect(send()).rejects.toThrow('connection closed')
  await Bun.sleep(50)
  expect(calls.filter((method) => method === 'session/prompt')).toHaveLength(1)
})
