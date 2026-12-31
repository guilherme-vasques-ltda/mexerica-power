// The chat route with a plan, against a stub of the computer's agent: what a reconnection and a
// message left in the queue do to a plan that waits.
import * as agentRoutes from '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import * as runAdmission from '@/lib/agent/run-admission'
import { installQueuedTurnStarter } from '@/lib/agent/session-released'
import { configureTurnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'

type Call = { id?: number; method?: string; params?: { sessionId?: string; prompt?: unknown } }

const computer: { working?: Promise<void>; answer: string } = { answer: '' }
const prompts: string[] = []
const idleState = (working: boolean) => ({
  schemaVersion: 2,
  epoch: 'runtime',
  revision: 1,
  state: working ? 'active' : 'dormant',
  phase: working ? 'working' : 'dormant',
  label: 'Ready',
  tools: [],
  actions: { send: !working, cancel: false, steer: false },
})
const gateway = Bun.serve({
  port: 0,
  fetch: (req, server) => (server.upgrade(req) ? undefined : new Response(null, { status: 400 })),
  websocket: {
    async message(ws, raw) {
      const { id, method = '', params } = JSON.parse(String(raw)) as Call

      if (typeof id !== 'number') return
      const send = (body: object) => {
        ws.send(JSON.stringify({ jsonrpc: '2.0', ...body }))
      }
      const results: Record<string, object> = {
        initialize: {
          protocolVersion: 1,
          agentCapabilities: {
            _meta: {
              'dev.openab/permissionRelay': true,
              'dev.openab/sessionAuthority': 2,
              'dev.openab/adapterVersion': 'opencode@1+mexerica-plan-first.1',
            },
          },
        },
        'session/new': { sessionId: `s_${randomUUID()}` },
        'session/resume': { _meta: { 'dev.openab/sessionAlive': true } },
        'session/state': idleState(computer.working !== undefined),
        'session/config_options': { configOptions: [] },
      }
      const name = method.replace('_openab/', '')

      if (name !== 'session/prompt') {
        send(
          results[name]
            ? { id, result: results[name] }
            : { id, error: { code: -32601, message: 'Method not found' } },
        )

        return
      }
      const { sessionId } = params ?? {}
      const text = computer.answer

      prompts.push(JSON.stringify(params?.prompt))
      send({ method: '_openab/session/prompt_accepted', params: { requestId: id, sessionId } })
      await computer.working
      send({
        method: 'session/update',
        params: {
          sessionId,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } },
        },
      })
      send({ id, result: { stopReason: 'end_turn' } })
    },
  },
})
const runtimeId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
let token = ''
let sessionId = ''

useConversationChatRoute({
  resolveConversationChatRuntime: async () =>
    ({
      runtime: 'opencode',
      runtimeId,
      endpoint: {
        backendUrl: 'http://127.0.0.1:9',
        url: `ws://127.0.0.1:${gateway.port}/acp`,
        authKey: 'fixture',
        provider: 'opencode',
        runtimeId,
      },
    }) as never,
})
const app = new Hono().route('/agent', agentRoutes.agent).onError(errorHandler)
const post = async (path: string, body: object) =>
  app.request(`/agent${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
const says = (text: string) => ({
  id: sessionId,
  teamId,
  streamId: randomUUID(),
  messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text }] }],
})
const planned = (text: string) => ({
  ...says(text),
  workspace: { kind: 'folder', path: '/copies/shop' },
  planFirst: { source: '/work/shop' },
  agentRuntime: 'opencode',
  runtimeId,
})
const decide = (version: number) =>
  post(`/conversations/${sessionId}/mexerica-plan-first?teamId=${teamId}`, {
    decision: 'approve',
    version,
  })
const plan = async () => (await agentConversations().findOne({ sessionId }))?.mexericaPlanFirst

async function until(done: () => boolean | Promise<boolean>) {
  const end = Date.now() + 20_000

  while (!(await done())) {
    if (Date.now() > end) throw new Error('Timed out')
    await Bun.sleep(20)
  }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('a plan on the chat route', () => {
  beforeAll(async () => {
    await connectDb()
    configureTurnRunner(agentRoutes as never)
    installQueuedTurnStarter(startQueuedTurn)
    const at = { createdAt: new Date(), updatedAt: new Date() }

    await users().insertOne({
      _id: new ObjectId(userId),
      name: 'Ana',
      username: userId,
      email: `${userId}@example.invalid`,
      language: 'en',
      avatarURL: '',
      ...at,
    } as never)
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Test',
      avatarUrl: '',
      ownerID: new ObjectId(userId),
      contactEmails: [],
      members: [{ userId: new ObjectId(userId), role: 'EDITOR', joinedAt: at.createdAt }],
      ...at,
    } as never)
    token = await createUserSession(userId)
  })
  beforeEach(() => {
    sessionId = randomUUID()
    prompts.length = 0
    computer.answer = 'Plan A: change the price.'
  })
  afterAll(async () => {
    installQueuedTurnStarter(null)
    await agentMessages().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId })
    await userSessions().deleteMany({ userId })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await users().deleteOne({ _id: new ObjectId(userId) })
    await gateway.stop(true)
    await closeDb()
  })

  test('a connection that drops while the plan is made comes back to it', async () => {
    const work = Promise.withResolvers<void>()

    computer.working = work.promise
    const body = planned('Change the price')
    const first = post('/chat', body).then((response) => response.text())

    await until(() => prompts.length === 1)
    const again = await post('/chat', { ...body, messages: [], resume: true, resumeFrom: 0 })

    expect(again.status).toBe(200)
    computer.working = undefined
    work.resolve()
    await first
    await until(async () => (await plan())?.stage === 'waiting')
  })

  test('a message that waited in the queue makes another version of the plan', async () => {
    const work = Promise.withResolvers<void>()

    computer.working = work.promise
    const first = post('/chat', planned('Change the price')).then((response) => response.text())

    await until(() => prompts.length === 1)
    await (await post('/chat', says('And delete the old customers'))).text()
    computer.answer = 'Plan B: change the price and delete the old customers.'
    computer.working = undefined
    work.resolve()
    await first
    await until(() => prompts.length === 2)
    await until(() => !runAdmission.localSessionHasWork(userId, sessionId))
    expect(await plan()).toMatchObject({ stage: 'waiting', version: 2 })
    expect((await decide(1)).status).toBe(409)
    expect((await decide(2)).status).toBe(200)
  })
})
