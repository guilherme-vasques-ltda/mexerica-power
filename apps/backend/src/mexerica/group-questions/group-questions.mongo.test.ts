// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { agentMessages } from '@/lib/agent/db'
import { agentConversations } from '@/lib/agent/db/shared'
import { listReminders, reminders, setupReminderIndexes } from '@/lib/agent/reminders'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { groupBotPauseReceipt, setGroupBotPause } from '../group-bot-pause/store'

import { deliverGroupQuestions, groupQuestionMessageId } from './delivery'
import { cancelGroupQuestion, listGroupQuestions, scheduleQuestion } from './schedule'

const actor = new ObjectId()
const owner = new ObjectId()
const team = new ObjectId()
const teamId = team.toHexString()
const userId = actor.toHexString()
const ownerId = owner.toHexString()
const agent = randomUUID()
const twin = randomUUID()
const sessionId = randomUUID()
const scope = { teamId, userId, sessionId }
const now = new Date('2026-12-01T15:00:00Z')
const due = new Date('2026-12-01T17:00:00Z')

const questions = () => reminders().find({ sessionId }).toArray()
const messages = () => agentMessages().find({ sessionId }).toArray()
const groupFilter = { sessionId }
const question = () => ({
  text: 'What needs reordering?',
  dueAt: '2026-12-01T14:00',
  timeZone: 'America/Sao_Paulo',
  agentId: agent,
  requestId: randomUUID(),
})
const make = () => scheduleQuestion(scope, question(), now)

describe.skipIf(!process.env.TEST_MONGODB_URI)('scheduled questions in internal groups', () => {
  beforeAll(async () => {
    await connectDb()
    await setupReminderIndexes()
    await teams().insertOne({
      _id: team,
      name: 'Question test',
      avatarUrl: '',
      ownerID: owner,
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [owner, actor].map((id) => ({ userId: id, role: 'ADMIN', joinedAt: now })),
    } as never)
    await agentConversations().insertMany(
      [agent, twin].map((id) => ({
        sessionId: id,
        teamId,
        userId: ownerId,
        title: 'Inventory',
        firstMessage: '',
        messageCount: 0,
        createdAt: now,
        lastActiveAt: now,
      })),
    )
  })
  beforeEach(async () => {
    await reminders().deleteMany({ sessionId })
    await agentMessages().deleteMany({ sessionId })
    await agentConversations().deleteMany(groupFilter)
    await agentConversations().insertOne({
      ...scope,
      userId: ownerId,
      title: 'Purchasing',
      kind: 'channel',
      group: true,
      participantIds: [userId],
      agentSessionIds: [agent, twin],
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
      // No model runs in the fixture. A notice is safe to skip after a context failure.
      timelineEvents: [agent, twin].map((agentId) => ({
        kind: 'agent_reply_failed',
        agentId,
        cause: 'context_too_long',
        at: new Date(),
      })),
    } as never)
  })
  afterAll(async () => {
    await reminders().deleteMany({ sessionId })
    await agentMessages().deleteMany({ sessionId })
    await agentConversations().deleteMany({ sessionId: { $in: [agent, twin, sessionId] } })
    await teams().deleteOne({ _id: team })
    await closeDb()
  })

  test('uses the chosen room member, not a matching name, and sends only once with two workers', async () => {
    const input = question()
    const row = await scheduleQuestion(scope, input, now)

    expect((await scheduleQuestion(scope, input, now))._id).toEqual(row._id)
    expect(row.dueAt).toEqual(due)
    expect(await listReminders({ userId }, { sessionId })).toEqual([])
    expect(await deliverGroupQuestions(new Date(+due - 1))).toBe(0)
    await Promise.all([deliverGroupQuestions(due), deliverGroupQuestions(due)])
    const [posted] = await messages()

    expect(await messages()).toHaveLength(1)
    expect(posted?.messageId).toBe(groupQuestionMessageId(row))
    expect(posted?.metadata).toMatchObject({
      sender: { id: userId },
      botMentions: [{ id: agent, mode: 'wake' }],
    })
    expect((await questions())[0]?.status).toBe('delivered')
    expect(await deliverGroupQuestions(new Date(+due + 180_000))).toBe(0)
  })

  test('recovers a receipt after a restart without posting twice', async () => {
    const row = await make()

    await deliverGroupQuestions(due)
    await reminders().updateOne(
      { _id: row._id },
      {
        $set: {
          status: 'pending',
          'groupQuestion.retryAt': new Date(+due + 120_000),
        },
      },
    )
    await deliverGroupQuestions(new Date(+due + 120_000))

    expect(await messages()).toHaveLength(1)
    expect((await questions())[0]?.status).toBe('delivered')
  })

  test('does not send when its author is removed or the agent is paused', async () => {
    const row = await make()

    await agentConversations().updateOne(groupFilter, { $pull: { participantIds: userId } })
    await deliverGroupQuestions(due)
    expect((await reminders().findOne({ _id: row._id }))?.failureReason).toBe('group_changed')
    await agentConversations().updateOne(groupFilter, { $addToSet: { participantIds: userId } })
    const paused = await make()
    const room = (await agentConversations().findOne(groupFilter))!

    await setGroupBotPause(room, agent)
    await deliverGroupQuestions(due)

    expect((await reminders().findOne({ _id: paused._id }))?.failureReason).toBe('agent_paused')
    expect(await messages()).toEqual([])
  })

  test('cancels an unclaimed question and refuses to cancel a claimed one', async () => {
    const row = await make()
    const stopped = await cancelGroupQuestion(scope, row._id.toHexString())
    const claimed = await make()

    await reminders().updateOne({ _id: claimed._id }, { $set: { attempts: 1 } })

    expect(stopped.status).toBe('cancelled')
    await expect(cancelGroupQuestion(scope, claimed._id.toHexString())).rejects.toThrow()
    await deliverGroupQuestions(due)
    expect((await messages()).map((message) => message.messageId)).toEqual([
      groupQuestionMessageId(claimed),
    ])
  })

  test('lists and can cancel every pending question when the group has more than 50', async () => {
    const original = await make()

    await reminders().insertMany(
      Array.from({ length: 52 }, (_, index) => ({
        ...original,
        _id: new ObjectId(),
        dedupeKey: randomUUID(),
        status: index < 50 ? 'pending' : 'failed',
      })),
    )
    const listing = await listGroupQuestions(scope)

    expect(listing.filter((entry) => entry.status === 'pending')).toHaveLength(51)
    expect((await cancelGroupQuestion(scope, original._id.toHexString())).status).toBe('cancelled')
  })

  test('protects old drafts from new group members and rejects access by a removed author', async () => {
    const row = await make()

    await agentConversations().updateOne(groupFilter, {
      $addToSet: { participantIds: new ObjectId().toHexString() },
    })
    await deliverGroupQuestions(due)
    expect(await messages()).toEqual([])
    expect((await questions())[0]?.failureReason).toBe('group_changed')
    await agentConversations().updateOne(groupFilter, { $pull: { participantIds: userId } })
    await expect(listGroupQuestions(scope)).rejects.toThrow('Group unavailable')
    await expect(cancelGroupQuestion(scope, row._id.toHexString())).rejects.toThrow(
      'Group unavailable',
    )
  })

  test('requires a fresh schedule after a pause was reviewed and resumed', async () => {
    const row = await make()
    const active = (await agentConversations().findOne(groupFilter))!

    await setGroupBotPause(active, agent)
    const paused = (await agentConversations().findOne(groupFilter))!

    await setGroupBotPause(paused, agent, await groupBotPauseReceipt(paused, agent))

    await deliverGroupQuestions(due)

    expect((await reminders().findOne({ _id: row._id }))?.failureReason).toBe('agent_paused')
    expect(await messages()).toEqual([])
  })
})
