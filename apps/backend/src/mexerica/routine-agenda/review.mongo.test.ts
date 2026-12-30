import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { agentTriggers, setupTriggerIndexes } from '@/lib/agent/trigger-db'
import { triggerHistory } from '@/lib/agent/trigger-history'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { useTriggerScheduler } from '@/lib/test/doubles/trigger-scheduler'
import { removeAccess, seedTeam } from '@/mexerica/workflows/access-test-support'

import type { AuthVariables } from '@/middleware/auth'

const scheduled: string[] = []

useTriggerScheduler({
  scheduleCronTrigger: async (id) => {
    scheduled.push(id)
  },
})
const { registerAgendaRoutes } = await import('@/routes/agent-triggers/agenda')
const { registerTriggerItemRoutes } = await import('@/routes/agent-triggers/items')
const { executeTrigger } = await import('@/lib/agent/trigger-executor')
const { deleteTrigger, listTriggers } = await import('@/lib/agent/trigger-service')
const { teamId, otherTeam, userId, otherUser } = {
  teamId: new ObjectId().toHexString(),
  otherTeam: new ObjectId().toHexString(),
  userId: new ObjectId().toHexString(),
  otherUser: new ObjectId().toHexString(),
}
const app = new Hono<{ Variables: AuthVariables }>()

app.use('*', async (c, next) => {
  c.set('userId', c.req.header('x-test-user') ?? userId)
  await next()
})
app.onError((error, c) => {
  if (!(error instanceof AppError)) throw error

  return c.json({ code: error.code }, error.status as 400 | 403 | 404 | 409)
})
registerAgendaRoutes(app)
registerTriggerItemRoutes(app)

const instructions = 'Summarize the week in this conversation.'
const draftChoice = {
  action: 'draft',
  timeZone: 'UTC',
  name: 'Weekly agenda',
  legacyInstructions: instructions,
}

type Answer = {
  state?: string
  trigger?: {
    id: string
    configRevision: number
    enabled: boolean
    cronExpression: string
    timeZone: string
    targetSessionId: string
    routineAgendaBotId: string
  }
  code?: string
}

function windowAccount(user = userId, team = teamId) {
  return async (method: string, route: string, body?: Record<string, unknown>) => {
    const join = route.includes('?') ? '&' : '?'
    const res = await app.request(`${route}${join}teamId=${team}`, {
      method,
      headers: { 'x-test-user': user, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })

    return { status: res.status, result: (await res.json()) as Answer }
  }
}

function review(result: Answer) {
  expect(result.state).toBe('created')
  expect(result.trigger).toBeDefined()

  return result.trigger!
}

async function conversation() {
  const botId = new ObjectId().toHexString()
  const targetSessionId = new ObjectId().toHexString()
  const at = new Date()
  const own = {
    userId,
    teamId,
    firstMessage: '',
    messageCount: 0,
    generalAccess: 'none' as const,
    createdAt: at,
    lastActiveAt: at,
  }

  await agentConversations().insertMany([
    { ...own, sessionId: botId, title: 'Private Agent', avatar: 'private' },
    { ...own, sessionId: targetSessionId, title: '', kind: 'channel', agentSessionIds: [botId] },
  ])

  return { targetSessionId, botId }
}

type Chat = Awaited<ReturnType<typeof conversation>>

const first = windowAccount()
const second = windowAccount()
const prepare = (chat: Chat, request = first) =>
  request('POST', '/routine-agenda', { ...chat, ...draftChoice })
const getOffer = (chat: Chat, request = first) =>
  request('GET', `/routine-agenda?${new URLSearchParams(chat)}`)
const accept = (id: string, revision: number, request = first) =>
  request('PATCH', `/${id}`, {
    enabled: true,
    configRevision: revision,
    routineAgendaDecision: 'accept',
  })

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'weekly agenda reviewed in the private conversation',
  () => {
    beforeAll(async () => {
      if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
        throw new Error('Use an isolated test database')
      await connectDb()
      await seedTeam(teamId, [userId, otherUser])
      await seedTeam(otherTeam, [userId])
      const now = new Date()

      await users().insertOne({
        _id: new ObjectId(userId),
        email: `${userId}@example.test`,
        name: 'Agenda Owner',
        username: userId,
        avatarURL: '',
        language: 'pt-BR',
        createdAt: now,
        updatedAt: now,
      })
      await setupTriggerIndexes()
    })
    afterAll(async () => {
      await triggerHistory().deleteMany({ teamId })
      await agentMessages().deleteMany({ teamId })
      await agentTriggers().deleteMany({ teamId })
      await agentConversations().deleteMany({ teamId })
      await removeAccess(teamId)
      await removeAccess(otherTeam)
      await users().deleteOne({ _id: new ObjectId(userId) })
      await closeDb()
    })

    test('two sessions share an off draft, reject the old revision and schedule the current one once', async () => {
      const session = await conversation()
      const [a, b] = await Promise.all([prepare(session), prepare(session, second)])
      const firstDraft = review(a.result)
      const oldId = firstDraft.id

      expect(firstDraft).toMatchObject({
        targetSessionId: session.targetSessionId,
        routineAgendaBotId: session.botId,
      })
      expect((await prepare({ ...session, targetSessionId: session.botId })).result.state).toBe(
        'unavailable',
      )
      expect(
        (await prepare({ ...session, botId: (await conversation()).botId })).result.state,
      ).toBe('unavailable')
      expect(
        (await agentConversations().findOne({ sessionId: session.botId }))?.routineAgendaOffer,
      ).toBeUndefined()

      expect(review(b.result)).toEqual(firstDraft)
      expect(firstDraft.enabled).toBe(false)
      expect(scheduled).not.toContain(oldId)
      expect((await first('PATCH', `/${oldId}`, { enabled: true })).status).toBe(409)
      expect((await first('POST', `/${oldId}/test-fire`, {})).status).toBe(409)
      expect(
        (
          await first('POST', '/', {
            triggerType: 'cron',
            teamId,
            targetSessionId: session.botId,
            name: 'Legacy agenda',
            messageTemplate: instructions,
            cronExpression: '0 9 * * 1',
            timeZone: 'UTC',
            dedupeKey: `agenda-preview:${'a'.repeat(64)}`,
          })
        ).status,
      ).toBe(409)

      expect(
        (
          await second('PATCH', `/${oldId}`, {
            cronExpression: '30 11 * * 5',
            timeZone: 'America/Sao_Paulo',
            configRevision: firstDraft.configRevision,
          })
        ).status,
      ).toBe(200)
      expect((await accept(oldId, firstDraft.configRevision)).result.code).toBe('trigger_changed')
      expect(
        (await accept(oldId, firstDraft.configRevision, windowAccount(userId, otherTeam))).status,
      ).toBe(404)
      expect(
        (await accept(oldId, firstDraft.configRevision, windowAccount(otherUser))).status,
      ).toBe(404)
      expect(
        (
          await second('PATCH', `/${oldId}`, {
            targetSessionId: (await conversation()).targetSessionId,
          })
        ).status,
      ).toBe(400)
      expect(
        await agentTriggers().countDocuments({
          targetSessionId: session.targetSessionId,
          enabled: true,
        }),
      ).toBe(0)

      const updated = review((await getOffer(session, windowAccount())).result)

      expect(updated).toMatchObject({
        id: oldId,
        enabled: false,
        cronExpression: '30 11 * * 5',
        timeZone: 'America/Sao_Paulo',
      })
      const acceptance = await Promise.all([
        accept(oldId, updated.configRevision),
        accept(oldId, updated.configRevision, second),
      ])

      expect(acceptance.map(({ status }) => status).sort((a, b) => a - b)).toEqual([200, 409])
      expect(scheduled.filter((id) => id === oldId)).toHaveLength(1)
      expect(
        await agentTriggers().countDocuments({
          targetSessionId: session.targetSessionId,
          enabled: true,
        }),
      ).toBe(1)
      const trigger = await agentTriggers().findOne({ _id: new ObjectId(oldId) })

      expect(trigger).not.toBeNull()
      expect(trigger?.messageTemplate).not.toBe(instructions)
      const visibleInBot = await listTriggers({ userId, teamId }, session.botId)

      expect(visibleInBot.map(({ id }) => id)).toEqual([oldId])
      expect(visibleInBot[0]?.targetSessionId).toBe(session.targetSessionId)
      const slot = new Date()
      const fire = {
        runKind: 'scheduled' as const,
        cronJob: true as const,
        scheduledFor: slot,
        fireId: 'slot',
      }

      // No runtime or model connection was configured. A repeated fire only writes the private transcript.
      await executeTrigger(trigger!, undefined, fire)
      await executeTrigger(trigger!, undefined, fire)
      const messages = await agentMessages().find({ sessionId: session.targetSessionId }).toArray()

      expect(messages).toHaveLength(1)
      const source = await agentConversations().findOne({ sessionId: session.targetSessionId })

      expect(source?.metadata?.locale).toBeUndefined()
      expect(messages[0]).toMatchObject({
        sessionId: session.targetSessionId,
        role: 'user',
        parts: [{ type: 'text', text: 'Weekly agenda\n\nNenhuma automação nos próximos 7 dias.' }],
      })
      expect(
        await agentMessages().countDocuments({
          teamId,
          sessionId: { $ne: session.targetSessionId },
        }),
      ).toBe(0)

      expect(
        (
          await second('PATCH', `/${oldId}`, {
            cronExpression: '0 11 * * 2',
            configRevision: trigger!.configRevision,
          })
        ).status,
      ).toBe(200)
      expect(review((await getOffer(session)).result).enabled).toBe(false)
      expect((await first('PATCH', `/${oldId}`, { enabled: true })).status).toBe(409)
    })

    test('declining once persists across sessions and cannot be undone by a stale activation', async () => {
      const beforeDraft = await conversation()

      expect(
        (
          await first('POST', '/routine-agenda', {
            ...beforeDraft,
            action: 'decline',
          })
        ).result.state,
      ).toBe('closed')
      expect((await prepare(beforeDraft, second)).result.state).toBe('closed')
      expect(
        await agentTriggers().countDocuments({ targetSessionId: beforeDraft.targetSessionId }),
      ).toBe(0)

      const session = await conversation()
      const draft = review((await prepare(session)).result)

      expect(
        (
          await second('PATCH', `/${draft.id}`, {
            routineAgendaDecision: 'decline',
            configRevision: draft.configRevision,
          })
        ).status,
      ).toBe(200)
      expect((await getOffer(session)).result.state).toBe('closed')
      expect((await accept(draft.id, draft.configRevision)).status).toBe(404)
      expect(
        await agentTriggers().countDocuments({
          targetSessionId: session.targetSessionId,
          enabled: true,
        }),
      ).toBe(0)
    })

    test('revoking the pair stops activation and delivery without following a replacement conversation', async () => {
      const origin = await conversation()
      const draft = review((await prepare(origin)).result)
      const alternate = await conversation()

      // Moving the same Bot to another chat never changes the draft's destination.
      await agentConversations().updateOne(
        { sessionId: origin.targetSessionId },
        { $set: { agentSessionIds: [] } },
      )
      await agentConversations().updateOne(
        { sessionId: alternate.targetSessionId },
        { $set: { agentSessionIds: [origin.botId] } },
      )
      expect((await accept(draft.id, draft.configRevision)).status).toBe(404)
      expect((await getOffer(origin)).result.state).toBe('unavailable')

      await agentConversations().updateOne(
        { sessionId: alternate.targetSessionId },
        { $set: { archivedAt: new Date() } },
      )
      await agentConversations().updateOne(
        { sessionId: origin.targetSessionId },
        { $set: { agentSessionIds: [origin.botId] } },
      )
      expect((await accept(draft.id, draft.configRevision)).status).toBe(200)
      const active = await agentTriggers().findOne({ _id: new ObjectId(draft.id) })

      expect(active).not.toBeNull()
      await agentConversations().updateOne({ sessionId: origin.botId }, { $set: { public: true } })
      await expect(
        executeTrigger(active!, undefined, { runKind: 'manual', fireId: 'after-revocation' }),
      ).rejects.toMatchObject({ code: 'agenda_unavailable' })
      expect(
        await agentMessages().countDocuments({
          sessionId: { $in: [origin.targetSessionId, origin.botId, alternate.targetSessionId] },
        }),
      ).toBe(0)
      await deleteTrigger(draft.id, { userId, teamId })
    })

    test('a deleted proposal and a conversation that lost private access stay unavailable', async () => {
      const removed = await conversation()
      const draft = review((await prepare(removed)).result)

      await deleteTrigger(draft.id, { userId, teamId })
      expect((await getOffer(removed, second)).result.state).toBe('unavailable')
      expect((await prepare(removed)).result.state).toBe('unavailable')
      expect((await accept(draft.id, draft.configRevision)).status).toBe(404)

      const shared = await conversation()
      const change = review((await prepare(shared)).result)

      await agentConversations().updateOne(
        { sessionId: shared.targetSessionId },
        { $set: { participantIds: [otherUser] } },
      )
      expect((await getOffer(shared, second)).result.state).toBe('unavailable')
      expect((await accept(change.id, change.configRevision)).status).toBe(404)

      const noMembership = await conversation()
      const lost = review((await prepare(noMembership)).result)

      await teams().updateOne(
        { _id: new ObjectId(teamId) },
        { $pull: { members: { userId: new ObjectId(userId) } } },
      )
      expect((await accept(lost.id, lost.configRevision)).status).toBe(404)
      expect(await agentTriggers().countDocuments({ teamId, enabled: true })).toBe(0)
    })
  },
)
