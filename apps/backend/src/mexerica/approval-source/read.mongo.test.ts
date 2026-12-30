// A real ACP channel_post approval, using its stored wait and live agent HTTP route on MongoDB.
// The runtime request transport and the AI waiting for the answer are test doubles.
import { useFakeRuntimeRequests } from '@/lib/test/doubles/runtime-request-store'
import '@/routes/agent'

import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { registerPreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'
import { parseSessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { agent } from '@/routes/agent/router'

const requests = useFakeRuntimeRequests()
const teamId = new ObjectId().toHexString()
const actorId = new ObjectId().toHexString()
const channelOwner = new ObjectId().toHexString()
let viewer = actorId
let agentRun = false
let member = true
const app = new Hono().route('/agent', agent)

useIdentity({
  getTeamMembership: async () => (member ? ({ role: 'MEMBER' } as never) : null),
  authenticateToken: async () =>
    ({ user: { id: viewer }, sessionId: 'signed-in-app', ...(agentRun && { agentRun }) }) as never,
})

app.onError(errorHandler)
beforeAll(async () => {
  await connectDb()
})
beforeEach(() => {
  viewer = actorId
  agentRun = false
  member = true
})
afterAll(async () => {
  const sessions = await agentConversations().find({ teamId }).toArray()

  await agentMessages().deleteMany({
    sessionId: { $in: sessions.map((session) => session.sessionId) },
  })
  await agentConversations().deleteMany({ teamId })
  await closeDb()
})

async function fixture() {
  const sessionId = randomUUID()
  const channelId = randomUUID()
  const at = new Date()
  const base = {
    teamId,
    title: 'Fictional budget',
    firstMessage: '',
    messageCount: 1,
    createdAt: at,
    lastActiveAt: at,
    generalAccess: 'none' as const,
  }

  await agentConversations().insertMany([
    { ...base, sessionId, userId: actorId, avatar: { emoji: 'A', color: 'orange' } } as never,
    {
      ...base,
      sessionId: channelId,
      userId: channelOwner,
      kind: 'channel',
      participantIds: [actorId],
      agentSessionIds: [sessionId],
    },
  ])
  const insertPost = async (index: number, text: string) => {
    const messageId = randomUUID()

    await agentMessages().insertOne({
      sessionId: channelId,
      userId: channelOwner,
      role: 'user',
      messageId,
      index,
      parts: [{ type: 'text', text }],
      createdAt: at,
      updatedAt: at,
    })

    return messageId
  }
  const messageId = await insertPost(2, 'Budget in this chat: R$ 780.')
  const otherMessageId = await insertPost(4, 'Another action reads this other message.')

  const ask = async (
    replyTo?: number,
    destination = channelId,
    title = 'mcp__nuphos-tools__channel_post',
  ) => {
    const toolCallId = randomUUID()
    const emitted = Promise.withResolvers<Record<string, unknown>>()
    const answer = Promise.withResolvers<{ timedOut: true }>()
    const turn = handleOpenAbPermissionRequest(
      {
        userId: actorId,
        conversationId: sessionId,
        request: {
          sessionId: 'runtime-session',
          toolCall: {
            toolCallId,
            title,
            rawInput: {
              channelId: destination,
              text: 'x'.repeat(8_200),
              label: 'Send reply',
              replyTo,
            },
          },
          options: [{ optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' }],
        },
        emit: (frame) => {
          if (frame.type === 'tool-approval-request') emitted.resolve(frame)
        },
        handleTool: () => undefined,
      },
      {
        getSessionBypass: async () => false,
        registerWait: registerPreviewWait,
        awaitDecision: () => answer.promise,
        refuseReserved: async () => false,
        skybergaChat: async () => null,
      },
    )
    const frame = await Promise.race([
      emitted.promise,
      turn.then(() => {
        throw new Error('The approval must actually reach the conversation card')
      }),
    ])
    const waitId = String(frame.approvalId).replace(/^openab:/, '')
    const key = `${sessionId}:${waitId}`

    answer.resolve({ timedOut: true })
    await turn

    return {
      toolCallId,
      waitId,
      frame,
      runtime: requests.records.get(key)!,
      read: (call = toolCallId, team = teamId) =>
        app.request(
          `/agent/conversations/${sessionId}/tool-approvals/${waitId}/source?teamId=${team}&toolCallId=${call}`,
          { headers: { authorization: 'Bearer test-auth' } },
        ),
    }
  }

  return { sessionId, channelId, messageId, otherMessageId, ask }
}

test('binds the explicit quote to the real action before preview truncation, reads it without deciding', async () => {
  const c = await fixture()
  const a = await c.ask(2)
  const b = await c.ask(4)
  const read = await a.read()

  expect(a.frame).toMatchObject({ hasSource: true })
  expect(typeof a.runtime.wait.toolCall?.input).toBe('string')
  expect(read.status).toBe(200)
  expect(read.headers.get('cache-control')).toBe('no-store')
  expect(await read.json()).toEqual({
    channelId: c.channelId,
    messageId: c.messageId,
    text: 'Budget in this chat: R$ 780.',
  })
  expect((await b.read()).status).toBe(200)
  expect((await (await b.read()).json()).messageId).toBe(c.otherMessageId)
  expect((await a.read(b.toolCallId)).status).toBe(404)
  expect(a.runtime.decision).toBeNull()
  const stored = await agentConversations().findOne({ sessionId: c.sessionId })
  const card = stored?.approvalCards?.find((entry) => entry.waitId === a.waitId)

  expect(card).toMatchObject({ hasSource: true, status: 'waiting' })
  expect(card).not.toHaveProperty('source')
  expect(card).not.toHaveProperty('messageId')
  expect(JSON.stringify(card)).not.toContain(c.channelId)
  expect(
    parseSessionExecutionState({
      state: 'active',
      epoch: 'e',
      revision: 1,
      requests: [a.runtime.wait],
    }).requests?.[0],
  ).not.toHaveProperty('approvalCard')
})

test('does not pick a recent source, a wrong destination or any other tool with similar input', async () => {
  const c = await fixture()

  for (const approval of [
    await c.ask(),
    await c.ask(99),
    await c.ask(2, randomUUID()),
    await c.ask(2, c.channelId, 'mcp__nuphos-tools__channel_read'),
  ]) {
    expect(approval.frame).not.toHaveProperty('hasSource')
    expect((await approval.read()).status).toBe(404)
    expect(approval.runtime.decision).toBeNull()
  }
})

test('keeps content private after an edit, deletion or loss of conversation or actor access', async () => {
  const c = await fixture()
  const a = await c.ask(2)
  const b = await c.ask(4)

  agentRun = true
  expect((await a.read()).status).toBe(403)
  agentRun = false
  viewer = channelOwner
  expect((await a.read()).status).toBe(404)
  viewer = actorId
  expect((await a.read(a.toolCallId, new ObjectId().toHexString())).status).toBe(404)
  member = false
  expect((await a.read()).status).toBe(404)
  member = true
  await agentMessages().updateOne({ messageId: c.messageId }, { $set: { updatedAt: new Date(0) } })
  await agentMessages().deleteOne({ messageId: c.otherMessageId })
  expect((await a.read()).status).toBe(404)
  expect((await b.read()).status).toBe(404)
})

test('rechecks access and expiration while the source is being read', async () => {
  const c = await fixture()
  const a = await c.ask(2)
  const b = await c.ask(4)
  const revoked = requests.hold('read')
  const reading = a.read()

  await revoked.taken
  await agentConversations().updateOne({ sessionId: c.channelId }, { $set: { participantIds: [] } })
  revoked.release()
  const denied = await reading

  expect(denied.status).toBe(404)
  expect(await denied.text()).not.toContain(c.messageId)
  await agentConversations().updateOne(
    { sessionId: c.channelId },
    { $set: { participantIds: [actorId] } },
  )
  const expiring = requests.hold('read')
  const later = b.read()

  await expiring.taken
  b.runtime.wait.deadlineAt = 0
  expiring.release()
  expect((await later).status).toBe(404)
  expect(a.runtime.decision).toBeNull()
  expect(b.runtime.decision).toBeNull()
})
