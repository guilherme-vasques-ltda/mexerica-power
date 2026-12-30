// Verifies the adjustment handshake on the persisted request, its Task and the actual queue.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { delegationThreadId } from '@/lib/agent/delegation-thread-id'
import { localQueues, pendingKey } from '@/lib/agent/pending-messages'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

import { botActor } from './dispatch-deps'
import { ingestReport } from './dispatch-report'
import { bergaRequests, requestView } from './dispatch-store'
import { BERGA_SOURCE } from './marker'
import { createStepAdjustmentRoutes } from './step-adjustment-routes'

import type { BergaRequestDoc } from './dispatch-store'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const team = new ObjectId()
const owner = new ObjectId()
const teammate = new ObjectId()
const scope = { userId: owner.toHexString(), teamId: team.toHexString() }
const originSessionId = randomUUID()
const botId = randomUUID()
const requestNamespace = randomUUID().replaceAll('-', '')

function fixture(number: number, extra: Partial<BergaRequestDoc> = {}): BergaRequestDoc {
  const keyPrefix = number.toString(16).padStart(16, '0')
  const now = new Date()
  const doc: BergaRequestDoc = {
    _id: keyPrefix + requestNamespace + 'a'.repeat(16),
    ...scope,
    originSessionId,
    title: 'Campaign',
    turnKey: String(number),
    status: 'done',
    locale: 'en',
    steps: [],
    stepsHash: 'original',
    createdAt: now,
    updatedAt: now,
    deadlineAt: now,
    ...extra,
  }
  const key = `berga:${keyPrefix}:${'b'.repeat(24)}:0`

  doc.steps = [
    {
      index: 0,
      key,
      botId,
      sessionId: delegationThreadId(botActor(doc, botId), key),
      title: 'Prepare the same campaign',
      status: 'done',
      dependsOn: [],
      prompt: 'Original',
      prepared: true,
      outcome: {
        kind: 'done',
        summary: 'Original result',
        evidence: '',
        remaining: '',
        reportId: 'original',
        at: now,
      },
    },
  ]

  return doc
}

function conversation(
  sessionId: string,
  extra: Partial<AgentConversation> = {},
): AgentConversation {
  return {
    ...scope,
    sessionId,
    title: 'Campaign',
    createdAt: new Date(),
    lastActiveAt: new Date(),
    firstMessage: '',
    messageCount: 0,
    ...extra,
  }
}

async function seed(doc: BergaRequestDoc, extra: Partial<AgentConversation> = {}) {
  const step = doc.steps[0]

  if (!step) throw new Error('The adjustment fixture needs a step.')
  await bergaRequests().insertOne(doc)
  await agentConversations().insertOne(
    conversation(step.sessionId, {
      parentSessionId: step.botId,
      generalAccess: 'none',
      delegation: { requestId: step.key, promptHash: 'original', ready: true },
      ...extra,
    }),
  )

  return { index: step.index, sessionId: step.sessionId }
}

function appFor(userId = scope.userId, teamId = scope.teamId) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('userId', userId)
    c.set('teamId', teamId)
    await next()
  })
  app.route('/', createStepAdjustmentRoutes())

  return app
}

const path = (doc: BergaRequestDoc) => `/requests/${doc._id}/adjustments`
const app = appFor()
const confirm = (
  doc: BergaRequestDoc,
  target: { index: number; sessionId: string },
  client = app,
) =>
  client.request(path(doc), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(target),
  })

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'Adjustments recheck the original private work',
  () => {
    beforeAll(async () => {
      await connectDb()
      await db()
        .collection('teams')
        .insertOne({
          _id: team,
          ownerID: owner,
          createdAt: new Date(),
          name: 'Test',
          members: [
            { userId: owner, role: 'ADMINISTRATOR' },
            { userId: teammate, role: 'EDITOR' },
          ],
        })
      await agentConversations().insertMany([
        conversation(originSessionId, { metadata: { source: BERGA_SOURCE } }),
        conversation(botId, { avatar: '05-rembrandt' }),
      ])
    })

    afterAll(async () => {
      await bergaRequests().deleteMany(scope)
      await agentConversations().deleteMany(scope)
      await db().collection('teams').deleteOne({ _id: team })
      await closeDb()
    })

    test('same names do not affect the destination, and validation does not update either request', async () => {
      const aurora = fixture(1)
      const other = fixture(2)
      const target = await seed(aurora)
      const namesake = await seed(other)

      expect(requestView(aurora).canInspectAdjustments).toBe(true)
      expect(requestView(aurora, 'model').canInspectAdjustments).toBeUndefined()
      const listed = await app.request(path(aurora))

      expect(await listed.json()).toEqual({ steps: [target] })
      expect((await confirm(aurora, namesake)).status).toBe(409)
      expect((await confirm(aurora, target, appFor(teammate.toHexString()))).status).toBe(404)
      expect(
        (await confirm(aurora, target, appFor(scope.userId, new ObjectId().toHexString()))).status,
      ).toBe(404)
      for (let click = 0; click < 2; click++) {
        const response = await confirm(aurora, target)

        expect(response.status).toBe(200)
        expect(await response.json()).toEqual(target)
      }
      expect(await bergaRequests().findOne({ _id: aurora._id })).toEqual(aurora)
      expect(await bergaRequests().findOne({ _id: other._id })).toEqual(other)
    }, 30_000)

    test('an archived, reassigned, busy or held step is refused on revalidation', async () => {
      const doc = fixture(3)
      const target = await seed(doc)
      const { sessionId } = target
      const filter = { sessionId, ...scope }

      expect(await (await app.request(path(doc))).json()).toEqual({ steps: [target] })
      await agentConversations().updateOne(filter, { $set: { archivedAt: new Date() } })
      expect((await confirm(doc, target)).status).toBe(409)
      await agentConversations().updateOne(filter, {
        $unset: { archivedAt: '' },
        $set: { parentSessionId: 'former-assignment' },
      })
      expect((await confirm(doc, target)).status).toBe(409)
      await agentConversations().updateOne(filter, { $set: { parentSessionId: botId } })
      await agentConversations().updateOne(filter, { $set: { generalAccess: 'view' } })
      expect((await confirm(doc, target)).status).toBe(409)
      await agentConversations().updateOne(filter, {
        $set: { generalAccess: 'none', participantIds: [teammate.toHexString()] },
      })
      expect((await confirm(doc, target)).status).toBe(409)
      await agentConversations().updateOne(filter, {
        $unset: { participantIds: '' },
        $set: {
          inputRequests: [
            {
              id: 'question',
              category: 'preference',
              question: 'Continue?',
              status: 'open',
              askedAt: new Date(),
            },
          ],
        },
      })
      expect((await confirm(doc, target)).status).toBe(409)
      await agentConversations().updateOne(filter, { $unset: { inputRequests: '' } })

      const queue = pendingKey(scope.userId, sessionId)

      localQueues.set(queue, [
        {
          id: 'unsent',
          renderedText: 'question',
          source: 'test',
          receivedAt: new Date().toISOString(),
        },
      ])
      try {
        expect((await confirm(doc, target)).status).toBe(409)
      } finally {
        localQueues.delete(queue)
      }
      const step = doc.steps[0]

      if (!step) throw new Error('The adjustment fixture needs a step.')
      expect(
        await ingestReport(doc, step, {
          id: 'late',
          status: 'done',
          summary: 'Late reply',
          at: new Date(),
        }),
      ).toBe(false)
      expect((await confirm(doc, target)).status).toBe(409)
      const persisted = (await bergaRequests().findOne({ _id: doc._id }))?.steps[0]

      expect(persisted?.heldReport?.reportId).toBe('late')
      expect(persisted?.outcome).toEqual(step.outcome)
    }, 30_000)

    test('reserved specialists and work from a channel are unavailable', async () => {
      const doc = fixture(4)
      const target = await seed(doc)

      await agentConversations().updateOne(
        { sessionId: botId },
        { $set: { reservedFromBots: true } },
      )
      try {
        expect(await (await app.request(path(doc))).json()).toEqual({ steps: [] })
        expect((await confirm(doc, target)).status).toBe(409)
      } finally {
        await agentConversations().updateOne(
          { sessionId: botId },
          { $unset: { reservedFromBots: '' } },
        )
      }

      const fromChannel = fixture(5, { originChannelId: 'other-audience' })
      const channelTarget = await seed(fromChannel)

      expect(requestView(fromChannel).canInspectAdjustments).toBeUndefined()
      expect((await confirm(fromChannel, channelTarget)).status).toBe(404)
    }, 30_000)
  },
)
