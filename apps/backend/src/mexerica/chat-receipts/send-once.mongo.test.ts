import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { getConversationMessages } from '@/lib/agent/db/conversations'
import { agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { AppError, errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import { replyMessageId } from './reply-id'
import { sendOnce } from './send-once'
import { chatReceipts, RECEIVING_LEASE_MS, takeDelivery } from './store'

import type { AuthVariables } from '@/middleware/auth'

const teamId = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const owner = new ObjectId().toHexString()
const guest = new ObjectId().toHexString()

useIdentity({ getTeamMembership: async () => ({ role: 'member' }) as never })

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) await connectDb()
})
afterAll(async () => {
  if (!process.env.TEST_MONGODB_URI) return
  await chatReceipts().deleteMany({ teamId: { $in: [teamId, other] } })
  await agentMessages().deleteMany({ userId: owner })
  await closeDb()
})

type Turn = 'store' | 'queue' | 'refuse' | 'lose' | 'never'

/** The chat route in place of the real one: it counts what ran. */
function server(turn: { now: Turn }, enabled = true) {
  const ran: string[] = []
  const sessionId = `chat-${new ObjectId().toHexString()}`
  const app = new Hono<{ Variables: AuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('userId', c.req.header('x-user') ?? owner)
    if (c.req.header('x-token') === undefined) c.set('sessionId', 'signed-in')
    await next()
  })
  app.use(
    '/chat',
    sendOnce((c, id) => resolveVerifiedTeamId(c, readTeamIdCandidate(c, id)), {
      enabled: () => enabled,
      storedWithinMs: 400,
    }),
  )
  app.post('/chat', async (c) => {
    const body = await c.req.json<{
      id: string
      streamId?: string
      messages: { id: string; role: 'user'; parts: unknown[] }[]
    }>()
    const { id } = body.messages[0]!

    if (turn.now === 'refuse') throw new AppError(409, 'runtime_offline', 'offline')
    ran.push(id)
    if (turn.now === 'queue') return c.json({ status: 'queued' }, 202)
    if (turn.now === 'never') return new Response('data: x\n\n')
    await agentMessages().insertOne({
      sessionId: body.id,
      userId: owner,
      messageId: id,
      index: ran.length,
      role: 'user',
      parts: [],
      metadata: { sender: { id: c.get('userId') } },
    } as never)
    // The turn's reply is kept, but the first connection drops before the device sees it.
    if (turn.now === 'lose') {
      await agentMessages().insertOne({
        sessionId: body.id,
        userId: owner,
        messageId: replyMessageId(body.streamId!, body.messages),
        index: ran.length + 1,
        role: 'assistant',
        parts: [{ type: 'text', text: 'The budget is ready.' }],
      } as never)
      throw new Error('connection reset')
    }

    return new Response('data: x\n\n')
  })

  return {
    ran,
    sessionId,
    send: (
      message = new ObjectId().toHexString(),
      extra: object = {},
      headers: Record<string, string> = {},
    ) =>
      app.request('/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({
          id: sessionId,
          teamId,
          sendOnce: true,
          messages: [{ id: message, role: 'user', parts: [{ type: 'text', text: 'Oi' }] }],
          ...extra,
        }),
      }),
  }
}

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'a message sent again after its connection was lost runs once and keeps one visible reply',
  async () => {
    const turn: { now: Turn } = { now: 'lose' }
    const { ran, send, sessionId } = server(turn)
    const id = 'lost-answer'
    const streamId = `${id}-turn`
    const first = await send(id, { streamId })

    expect(first.status).toBe(500)
    turn.now = 'store'
    const again = await send(id, { streamId })

    expect(again.status).toBe(202)
    expect(await again.json()).toEqual({ status: 'accepted', messageId: id })
    expect((await send(id, { streamId })).status).toBe(202)
    expect(ran).toEqual([id])
    const messages = await getConversationMessages(sessionId, owner)

    expect(messages.map(({ messageId, role }) => [messageId, role])).toEqual([
      [id, 'user'],
      [streamId, 'assistant'],
    ])
    expect(messages[1]?.parts).toEqual([{ type: 'text', text: 'The budget is ready.' }])
  },
)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'two deliveries at the same moment run one turn',
  async () => {
    const { ran, send } = server({ now: 'store' })
    const answers = await Promise.all([send('twice'), send('twice'), send('twice')])

    expect(ran).toEqual(['twice'])
    expect(answers.map(({ status }) => status).filter((status) => status === 202)).not.toHaveLength(
      0,
    )
    expect(answers.every(({ status }) => status === 202 || status === 409)).toBe(true)
    expect((await send('twice')).status).toBe(202)
  },
)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'a queued message is accepted, and not queued again',
  async () => {
    const { ran, send } = server({ now: 'queue' })

    expect((await send('queued')).status).toBe(202)
    expect((await send('queued')).status).toBe(202)
    expect(ran).toEqual(['queued'])
  },
)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'a refusal frees the message for the next try',
  async () => {
    const turn: { now: Turn } = { now: 'refuse' }
    const { ran, send } = server(turn)
    const refused = await send('refused')

    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      'runtime_offline',
    )
    turn.now = 'store'
    expect((await send('refused')).status).toBe(202)
    expect(ran).toEqual(['refused'])
  },
)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'a turn whose message was not kept yet is not confirmed nor run again',
  async () => {
    const { ran, send } = server({ now: 'never' })

    expect((await send('unconfirmed')).status).toBe(503)
    expect((await send('unconfirmed')).status).toBe(409)
    expect(ran).toEqual(['unconfirmed'])
  },
)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'the same id from another person or team is another message',
  async () => {
    const { ran, send } = server({ now: 'queue' })

    await send('shared')
    await send('shared', {}, { 'x-user': guest })
    await send('shared', { teamId: other })
    expect(ran).toEqual(['shared', 'shared', 'shared'])
  },
)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'a delivery a stopped server left halfway is taken after its lease',
  async () => {
    const scope = { teamId, actorUserId: owner, sessionId: `lease-${teamId}`, messageId: 'halfway' }
    const start = new Date()

    expect(await takeDelivery(scope, start)).toBeObject()
    expect(await takeDelivery(scope, new Date(start.getTime() + 1000))).toBe('busy')
    const later = new Date(start.getTime() + RECEIVING_LEASE_MS)
    const both = await Promise.all([takeDelivery(scope, later), takeDelivery(scope, later)])

    expect(both.filter((taken) => taken === 'busy')).toHaveLength(1)
  },
)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'without the field, off, from a token or with more than one message',
  async () => {
    const on = server({ now: 'store' })

    expect((await on.send('plain', { sendOnce: undefined })).status).toBe(200)
    expect((await on.send('token', {}, { 'x-token': '1' })).status).toBe(409)
    expect((await on.send('resume', { resume: true })).status).toBe(400)
    expect((await on.send('empty', { messages: [] })).status).toBe(400)
    expect(on.ran).toEqual(['plain'])
    const off = server({ now: 'store' }, false)

    expect((await off.send('off')).status).toBe(409)
    expect(off.ran).toEqual([])
  },
)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'a receipt never acknowledges a different message',
  async () => {
    const { send, ran } = server({ now: 'queue' })
    const id = 'changed-content'

    expect((await send(id)).status).toBe(202)
    const changed = await send(id, {
      messages: [{ id, role: 'user', parts: [{ type: 'text', text: 'Another request' }] }],
    })

    expect(changed.status).toBe(409)
    expect((await send(id)).status).toBe(202)
    expect(ran).toEqual([id])
  },
)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'taking over an expired legacy receipt binds the content of the new delivery',
  async () => {
    const { send, ran, sessionId } = server({ now: 'queue' })
    const id = 'legacy-expired'
    const scope = { teamId, actorUserId: owner, sessionId, messageId: id }

    expect(await takeDelivery(scope, new Date(Date.now() - RECEIVING_LEASE_MS))).toBeObject()
    expect((await send(id)).status).toBe(202)
    const changed = await send(id, {
      messages: [{ id, role: 'user', parts: [{ type: 'text', text: 'A different request' }] }],
    })

    expect(changed.status).toBe(409)
    expect(await changed.json()).toMatchObject({ error: { code: 'message_id_conflict' } })
    expect((await send(id)).status).toBe(202)
    expect(ran).toEqual([id])
  },
)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'an accepted legacy receipt stays accepted without inventing a hash from a resend',
  async () => {
    const { send, ran, sessionId } = server({ now: 'queue' })
    const id = 'legacy-accepted'
    const scope = { teamId, actorUserId: owner, sessionId, messageId: id }
    const legacy = await takeDelivery(scope)

    if (typeof legacy === 'string') throw new Error('expected a new receipt')
    await legacy.accept()
    expect((await send(id)).status).toBe(202)
    expect((await chatReceipts().findOne(scope))?.contentHash).toBeUndefined()
    expect(ran).toEqual([])
  },
)
