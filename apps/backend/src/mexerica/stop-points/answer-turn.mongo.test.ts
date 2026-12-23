// MEP-1782: an answer counts only for the question as it was shown, and the turn it starts is under
// the stop points of the run that asked. Real MongoDB, the real routes and queue; the runtime is a
// double. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { updateInputRequest } from '@/lib/agent/db/pending-decision'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { clearPendingUserMessages } from '@/lib/agent/pending-messages'
import * as runAdmission from '@/lib/agent/run-admission'
import { installQueuedTurnStarter } from '@/lib/agent/session-released'
import { configureTurnRunner } from '@/lib/agent/turn-runner'
import * as requestStore from '@/lib/claude-code-preview/runtime-request-store'
import * as execution from '@/lib/claude-code-preview/session-execution-state'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import * as agentRoutes from '@/routes/agent'

import { runStopPointsOf } from './answered'

type Prompt = { text?: string; message?: string }

const owner = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const sessionId = `stops-${teamId}`
const now = new Date()
const points = ['Enviar o e-mail', 'Pagar a conta']
const turns: { text: string; carried: string[] | undefined }[] = []
let token = ''

useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: () =>
    Promise.resolve({
      runtime: 'claude-code',
      endpoint: {
        url: 'ws://runtime.test/acp',
        authKey: 'k',
        external: true,
        provider: 'claude-code',
      },
    }),
  runClaudeCodePreviewPrompt: async (args: Prompt) => {
    // What a question asked during this turn would keep.
    const { runStopPoints } = await runStopPointsOf({ sessionId, teamId })

    turns.push({ text: `${args.message ?? ''}\n${args.text ?? ''}`, carried: runStopPoints })

    return { stopReason: 'end_turn' }
  },
} as never)

const app = new Hono().route('/agent', agentRoutes.agent).onError(errorHandler)
const post = (path: string, body: object, language = 'en') =>
  app.request(`/agent/conversations/${sessionId}/decisions/q1/${path}?teamId=${teamId}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'accept-language': language,
    },
    body: JSON.stringify(body),
  })
const yes = (revision?: number) =>
  post('answer', { choices: ['Enviar'], ...(revision === undefined ? {} : { revision }) }, 'pt-BR')
const isOpen = async () =>
  Boolean((await agentConversations().findOne({ sessionId }))?.inputRequests?.length)
const change = () => updateInputRequest(sessionId, owner, 'q1', { body: 'Para: todos os clientes' })

async function until(done: () => unknown) {
  const end = Date.now() + 20_000

  while (!(await done())) {
    if (Date.now() > end) throw new Error('Timed out')
    await Bun.sleep(20)
  }
}
const ran = () => until(() => turns.length > 0)
// A turn lets go of the conversation after its run ends; until then a message joins the queue, which
// is off here.
const idle = () => until(() => !runAdmission.localSessionHasWork(owner, sessionId))

describe.skipIf(!process.env.TEST_MONGODB_URI)('the answer to a stop point', () => {
  const spies = [
    spyOn(requestStore, 'runtimeRequestStore'),
    spyOn(execution, 'conversationExecutionState'),
  ] as const

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    spies[0].mockResolvedValue({ waits: [] } as never)
    spies[1].mockResolvedValue(execution.READY_FOR_NEXT_MESSAGE)
    await connectDb()
    configureTurnRunner(agentRoutes as never)
    await users().insertOne({
      _id: new ObjectId(owner),
      name: 'owner',
      username: owner,
      email: `${owner}@example.invalid`,
      language: 'pt-BR',
      avatarURL: '',
      createdAt: now,
      updatedAt: now,
    })
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Test',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [{ userId: new ObjectId(owner), role: 'EDITOR', joinedAt: now }],
    })
    token = await createUserSession(owner)
  })

  beforeEach(async () => {
    await idle()
    installQueuedTurnStarter(null)
    turns.length = 0
    await clearPendingUserMessages(owner, sessionId)
    await agentMessages().deleteMany({ sessionId })
    await agentConversations().deleteMany({ teamId })
    await agentConversations().insertOne({
      sessionId,
      teamId,
      userId: owner,
      title: 'Resumo',
      agentRuntime: 'claude-code',
      claudeCodePreview: true,
      generalAccess: 'none',
      firstMessage: 'hi',
      messageCount: 1,
      createdAt: now,
      lastActiveAt: now,
      inputRequests: [
        {
          id: 'q1',
          category: 'approval',
          question: 'Envio este e-mail?',
          body: 'Para: ana@example.invalid',
          options: ['Enviar', 'Não enviar'],
          status: 'open',
          askedAt: now,
          stopPoint: points[0],
          runStopPoints: points,
        },
      ],
    } as never)
  })

  afterAll(async () => {
    await idle()
    for (const spy of spies) spy.mockRestore()
    await clearPendingUserMessages(owner, sessionId)
    await agentMessages().deleteMany({ sessionId })
    await agentConversations().deleteMany({ teamId })
    await userSessions().deleteMany({ userId: owner })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await users().deleteOne({ _id: new ObjectId(owner) })
    await closeDb()
  })

  test('a yes to the question as it was is refused once the Bot changed it, and it stays open', async () => {
    await change()
    const refused = await yes(0)

    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({
      error: { code: 'decision_changed', message: 'Esta pergunta mudou. Leia de novo e responda.' },
    })
    expect(await isOpen()).toBe(true)
    expect(turns).toEqual([])
    expect((await yes(1)).status).toBe(200)
    await ran()
    expect(await isOpen()).toBe(false)
  })

  test('an app that sends no revision still answers, also after a change', async () => {
    await change()
    expect((await yes()).status).toBe(200)
    await ran()
    expect(await isOpen()).toBe(false)
  })

  test('a question already answered says so, not that it changed', async () => {
    expect((await yes(0)).status).toBe(200)
    await ran()
    const again = await yes(0)

    expect(again.status).toBe(409)
    expect(await again.json()).toMatchObject({ error: { code: 'decision_already_answered' } })
  })

  test('the turn an answer starts has every point of the run, and so does what it asks', async () => {
    expect((await yes(0)).status).toBe(200)
    await ran()
    expect(turns[0]?.text).toContain('1. "Enviar o e-mail"\n2. "Pagar a conta"')
    expect(turns[0]?.carried).toEqual(points)
    // Gone with the turn, so the person's next request is not under them.
    await until(async () => !(await runStopPointsOf({ sessionId, teamId })).runStopPoints)
  })

  test('a dismissal keeps the points too', async () => {
    expect((await post('resolve', { resolution: 'dismissed' })).status).toBe(200)
    await ran()
    expect(turns[0]?.text).toContain('2. "Pagar a conta"')
  })

  test('a plain message that closes the card brings the points of its run, and the next one does not', async () => {
    const say = (id: string) =>
      app.request('/agent/chat', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          id: sessionId,
          teamId,
          messages: [{ id, role: 'user', parts: [{ type: 'text', text: 'Pode enviar.' }] }],
        }),
      })

    expect((await say(`first-${teamId}`)).ok).toBe(true)
    await ran()
    expect(await isOpen()).toBe(false)
    expect(turns[0]?.text).toContain('1. "Enviar o e-mail"\n2. "Pagar a conta"')
    expect(turns[0]?.carried).toEqual(points)
    await idle()
    expect((await say(`second-${teamId}`)).ok).toBe(true)
    await until(() => turns.length > 1)
    expect(turns[1]?.text).not.toContain('nuphos_stop_points')
  })

  test('the answer to a question asked outside such a run brings no points', async () => {
    await agentConversations().updateOne(
      { sessionId },
      { $unset: { 'inputRequests.0.runStopPoints': '' } },
    )
    expect((await yes(0)).status).toBe(200)
    await ran()
    expect(turns[0]?.text).not.toContain('nuphos_stop_points')
    expect(turns[0]?.carried).toBeUndefined()
  })
})
