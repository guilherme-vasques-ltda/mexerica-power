import { afterAll, beforeAll, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { validReceiptId } from './acceptance'

import type { ClientSession } from 'mongodb'
import type { AuthVariables } from '@/middleware/auth'
import type { AgentChatBody } from '@/routes/agent/types'

const mongoTest = process.env.TEST_MONGODB_URI ? test : test.skip
const old = { version: 'old', key: Buffer.alloc(32, 1) }
const current = { version: 'current', key: Buffer.alloc(32, 2) }
const rowScope = () => ({
  teamId: 'team-fixture',
  ownerUserId: 'owner-fixture',
  actorUserId: 'owner-fixture',
  sessionId: randomUUID(),
  clientMessageId: randomUUID(),
})
const request = {
  text: 'fixture request',
  attachments: [],
  runtime: 'codex',
  model: 'fixture',
  mode: 'auto',
}
const fixture = () => db().collection('chat_receipt_test_fixture')

test('a receipt accepts UUIDv4 identifiers, not legacy ids or malformed scope input', () => {
  expect(validReceiptId(randomUUID())).toBe(true)
  expect(validReceiptId({ $ne: null })).toBe(false)
  expect(validReceiptId('legacy-id')).toBe(false)
})

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) await connectDb()
})

afterAll(async () => {
  if (process.env.TEST_MONGODB_URI) {
    await fixture().deleteMany({})
    await closeDb()
  }
})

async function implementation() {
  const module = await import('./acceptance').catch(() => null)

  expect(module).not.toBeNull()

  return module!
}

mongoTest(
  'concurrent acceptance inserts one authoritative message and one delivery before any dispatch',
  async () => {
    const { acceptChatReceipt, chatReceipts, startReceiptedDelivery } = await implementation()
    const scope = rowScope()
    const persist = async (messageId: string, session: ClientSession) => {
      await fixture().insertOne({ key: scope.sessionId, messageId, ...request }, { session })
    }
    const reload = async () => request
    const admitted = await Promise.all(
      Array.from({ length: 4 }, () =>
        acceptChatReceipt({ scope, intent: request, key: old, persist, reload }),
      ),
    )

    expect(new Set(admitted.map(({ id }) => id)).size).toBe(1)
    expect(await fixture().countDocuments({ key: scope.sessionId })).toBe(1)
    expect(await chatReceipts().countDocuments({ sessionId: scope.sessionId })).toBe(1)
    const launches = await Promise.all(admitted.map(({ id }) => startReceiptedDelivery(id)))

    expect(launches.filter(Boolean)).toHaveLength(1)
  },
)

mongoTest(
  'same intent after rotation and finish never re-enters turn authority; changed intent conflicts',
  async () => {
    const { acceptChatReceipt, finishReceiptedDelivery, startReceiptedDelivery } =
      await implementation()
    const scope = rowScope()
    let writes = 0
    const persist = async (_: string, session: ClientSession) => {
      writes++
      await fixture().insertOne({ key: scope.sessionId, voiceMarked: false }, { session })
    }
    const reload = async () => request
    const receipt = await acceptChatReceipt({ scope, intent: request, key: old, persist, reload })
    const lease = await startReceiptedDelivery(receipt.id)

    expect(lease).not.toBeNull()
    await finishReceiptedDelivery(receipt.id, lease!.runId, 'completed')
    await fixture().updateOne({ key: scope.sessionId }, { $set: { voiceMarked: true } })
    expect(
      await acceptChatReceipt({ scope, intent: request, key: current, persist, reload }),
    ).toMatchObject({ id: receipt.id, status: 'completed' })
    expect(await fixture().findOne({ key: scope.sessionId })).toMatchObject({ voiceMarked: true })
    expect(await startReceiptedDelivery(receipt.id)).toBeNull()
    await expect(
      acceptChatReceipt({
        scope,
        intent: { ...request, text: 'different fixture' },
        key: current,
        persist,
        reload,
      }),
    ).rejects.toMatchObject({ status: 409 })
    expect(writes).toBe(1)
  },
)

mongoTest(
  'failure between receipt creation and authoritative persistence aborts both writes',
  async () => {
    const { acceptChatReceipt, chatReceipts } = await implementation()
    const scope = rowScope()

    await expect(
      acceptChatReceipt({
        scope,
        intent: request,
        key: current,
        reload: async () => request,
        persist: async (messageId, session) => {
          await fixture().insertOne({ key: scope.sessionId, messageId }, { session })
          throw new Error('fixture transaction interrupted')
        },
      }),
    ).rejects.toThrow('fixture transaction interrupted')
    expect(await fixture().countDocuments({ key: scope.sessionId })).toBe(0)
    expect(await chatReceipts().countDocuments({ sessionId: scope.sessionId })).toBe(0)
  },
)

mongoTest(
  'the first accepted request creates one real conversation and one attributed message in its transaction',
  async () => {
    const module = await import('./transcript').catch(() => null)

    expect(module).not.toBeNull()
    const { acceptChatReceipt, replayChatReceipt } = await implementation()
    const scope = rowScope()
    const metadata = {
      version: 1 as const,
      source: 'nuphos' as const,
      sender: { type: 'user' as const, id: scope.actorUserId, displayName: 'Fixture' },
      sentAt: new Date(0).toISOString(),
    }
    const tracker = await acceptChatReceipt({
      scope,
      intent: request,
      key: current,
      persist: (messageId, session) =>
        module!.persistReceiptedTurn(
          scope,
          { ...request, runtime: 'codex' },
          messageId,
          metadata,
          session,
        ),
      reload: (messageId) => module!.reloadReceiptedIntent(scope, messageId),
    })
    const where = { sessionId: scope.sessionId, userId: scope.ownerUserId }

    expect(await agentConversations().countDocuments(where)).toBe(1)
    expect(await agentMessages().countDocuments(where)).toBe(1)
    expect(await agentMessages().findOne(where)).toMatchObject({
      role: 'user',
      messageId: tracker.messageId,
      metadata: { sender: { id: scope.actorUserId } },
    })
    expect(await module!.reloadReceiptedIntent(scope, tracker.messageId)).toEqual(request)
    await agentConversations().updateOne(where, { $set: { ownerTypedAt: new Date(0) } })
    expect(
      await replayChatReceipt({
        scope,
        intent: request,
        key: old,
        reload: (messageId) => module!.reloadReceiptedIntent(scope, messageId),
      }),
    ).toMatchObject({ id: tracker.id, messageId: tracker.messageId })
    expect(await agentConversations().findOne(where)).toMatchObject({ ownerTypedAt: new Date(0) })
    expect(
      await replayChatReceipt({
        scope: { ...scope, actorUserId: 'another-fixture' },
        intent: request,
        key: old,
        reload: async () => request,
      }),
    ).toBeNull()
    await agentMessages().deleteMany(where)
    await agentConversations().deleteMany(where)
  },
)

mongoTest(
  'a reconciler starts one delivery and refuses a queued message after its actor loses access',
  async () => {
    const implementation = await import('./delivery').catch(() => null)

    expect(implementation).not.toBeNull()
    const { acceptChatReceipt } = await import('./acceptance')

    for (const allowed of [false, true]) {
      const scope = rowScope()
      const admitted = await acceptChatReceipt({
        scope,
        intent: request,
        key: current,
        reload: async () => request,
        persist: async (messageId, session) => {
          await fixture().insertOne({ key: scope.sessionId, messageId }, { session })
        },
      })
      const calls: string[] = []
      const runner = {
        authorize: async () => allowed,
        acquire: async () => () => {},
        launch: async (job: { runId: string; signedIn?: true }) => {
          calls.push(job.runId)
          expect(job.signedIn).toBeUndefined()
        },
      }

      await Promise.all(
        [0, 1, 2].map(() => implementation!.reconcileChatDelivery(admitted.id, runner)),
      )
      expect(calls).toEqual(allowed ? [admitted.runId] : [])
      expect(
        await acceptChatReceipt({
          scope,
          intent: request,
          key: current,
          reload: async () => request,
          persist: async () => {
            throw new Error('a replay reached persistence')
          },
        }),
      ).toMatchObject({ status: allowed ? 'uncertain' : 'refused' })
    }
  },
)

mongoTest('the HTTP replay gate returns before any new-turn authority logic', async () => {
  const { receiptKey } = await import('./chat-gate')
  const { validateChatAdmission } = await import('@/routes/agent/chat-validate')
  const { acceptChatReceipt } = await implementation()
  const { persistReceiptedTurn, reloadReceiptedIntent } = await import('./transcript')
  const team = new ObjectId()
  const owner = new ObjectId()
  const other = new ObjectId()
  const oldKey = config.auth.jwtSecret
  const scope = {
    ...rowScope(),
    teamId: team.toHexString(),
    ownerUserId: owner.toHexString(),
    actorUserId: owner.toHexString(),
  }
  const now = new Date()
  const where = { sessionId: scope.sessionId, userId: scope.ownerUserId }
  const app = new Hono<{ Variables: AuthVariables }>()
  const intent = { ...request, runtime: 'codex' as const }
  let fresh = 0

  try {
    config.auth.jwtSecret = 'synthetic-test-key-only'
    await teams().insertOne({
      _id: team,
      name: 'Fixture',
      avatarUrl: '',
      contactEmails: [],
      ownerID: owner,
      members: [
        { userId: owner, role: 'ADMINISTRATOR', joinedAt: now },
        { userId: other, role: 'EDITOR', joinedAt: now },
      ],
      createdAt: now,
      updatedAt: now,
    })
    const accepted = await acceptChatReceipt({
      scope,
      intent,
      key: receiptKey(),
      persist: (id, session) =>
        persistReceiptedTurn(
          scope,
          intent,
          id,
          {
            version: 1,
            source: 'nuphos',
            sentAt: now.toISOString(),
            sender: { type: 'user', id: scope.actorUserId, displayName: 'Fixture' },
          },
          session,
        ),
      reload: (id) => reloadReceiptedIntent(scope, id),
    })

    await agentConversations().updateOne(where, { $set: { ownerTypedAt: new Date(0) } })
    app.onError(errorHandler)
    app.use('*', async (c, next) => {
      c.set('sessionId', 'fixture-session')
      c.set('userId', c.req.header('X-Fixture-Actor') ?? scope.ownerUserId)
      await next()
    })
    app.post('/', async (c) => {
      const reply = await validateChatAdmission(c, await c.req.json<AgentChatBody>(), scope.teamId)

      if (reply) return reply
      fresh++

      return c.json({ fresh: true })
    })
    const body = {
      id: scope.sessionId,
      clientMessageId: scope.clientMessageId,
      agentRuntime: 'codex',
      initialSessionConfig: { model: intent.model },
      messages: [
        { id: scope.clientMessageId, role: 'user', parts: [{ type: 'text', text: intent.text }] },
      ],
    }
    const post = (input: unknown, actor = scope.ownerUserId) =>
      app.request('/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Fixture-Actor': actor },
        body: JSON.stringify(input),
      })
    const repeated = await post(body)

    expect(repeated.status).toBe(200)
    expect(await repeated.json()).toMatchObject({ messageReceipt: { id: accepted.id } })
    expect((await post(body, other.toHexString())).status).toBe(409)
    expect((await post({ ...body, clientMessageId: randomUUID() })).status).toBe(409)
    expect(
      (await post({ ...body, messages: [{ id: scope.clientMessageId, role: 'user' }] })).status,
    ).toBe(409)
    expect(fresh).toBe(0)
    expect(await agentConversations().findOne(where)).toMatchObject({ ownerTypedAt: new Date(0) })
    expect(await (await post({ ...body, clientMessageId: undefined })).json()).toEqual({
      fresh: true,
    })
  } finally {
    config.auth.jwtSecret = oldKey
    await agentMessages().deleteMany(where)
    await agentConversations().deleteMany(where)
    await teams().deleteOne({ _id: team })
  }
})
