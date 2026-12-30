import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { postAsAgent } from '@/lib/agent/channel-chat'
import { channelNoticeSender, withChannelPosts } from '@/lib/agent/channel-wake'
import { channelNotice } from '@/lib/agent/db/channel-notes'
import { REMINDER_SENDER_PREFIX } from '@/mexerica/own-request/woken-by'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { wakeUpKey } from '@/lib/agent/pending-message-types'
import { buildPendingUserMessage } from '@/lib/agent/pending-messages'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { channelRoutes } from '@/routes/agent/routes-channels'

import type { AuthVariables } from '@/middleware/auth'
import type { GroupBotPauseReceipt } from './store'

setDefaultTimeout(240_000)

const teamId = new ObjectId().toHexString()
const owner = new ObjectId().toHexString()
const teammate = new ObjectId().toHexString()
const group = `group-${teamId}`
const second = `second-${teamId}`
const direct = `direct-${teamId}`
const lead = `lead-${teamId}`
const peer = `peer-${teamId}`
const watched: string[] = []

function request(who: string, path: string, method = 'GET', body?: object) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.onError(errorHandler)
  app.use(async (c, next) => {
    c.set('userId', who)
    c.set('sessionId', who)
    await next()
  })
  app.route('/', channelRoutes)

  return app.request(`/conversations/${path}?teamId=${teamId}`, {
    method,
    ...(body
      ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  })
}

const at = `${group}/agents/${lead}/group-pause`
const room = async (sessionId = group) => (await agentConversations().findOne({ sessionId }))!
const say = (roomId: string, text: string, extra = {}) =>
  request(owner, `${roomId}/channel-messages`, 'POST', { text, ...extra })

async function review() {
  const result = await request(owner, at)

  expect(result.status).toBe(200)

  return (await result.json()) as { receipt: GroupBotPauseReceipt; messages: { text: string }[] }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('individual agent pause in a group', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    installTurnRunner({
      claimAgentRunOrEnqueue: async ({ sessionId }) => {
        watched.push(sessionId)

        return { mode: 'queued' }
      },
    })
    const now = new Date()
    const base = {
      teamId,
      userId: owner,
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
    }

    await agentConversations().insertMany([
      { ...base, sessionId: lead, title: 'Redação', avatar: 'a1' },
      { ...base, sessionId: peer, title: 'Pesquisa', avatar: 'a2' },
      { ...base, sessionId: direct, title: '', kind: 'channel', agentSessionIds: [lead] },
      ...[group, second].map((sessionId) => ({
        ...base,
        sessionId,
        title: 'Campanha',
        kind: 'channel' as const,
        ...(sessionId === second ? { group: true as const } : {}),
        agentSessionIds: [lead, peer],
        leadAgentSessionId: lead,
        participantIds: [teammate],
      })),
    ])
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Test',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: [owner, teammate].map((id) => ({
        userId: new ObjectId(id),
        role: 'EDITOR',
        joinedAt: now,
      })),
    } as never)
  })

  afterAll(async () => {
    resetTurnRunner()
    await Promise.all([
      agentMessages().deleteMany({ sessionId: { $in: [group, second, direct] } }),
      agentConversations().deleteMany({ teamId }),
      teams().deleteOne({ _id: new ObjectId(teamId) }),
    ])
    await closeDb()
  })

  test('keeps other rooms and participants active; reviews and discards old wakes', async () => {
    const start = await room()
    const quote = await postAsAgent(group, await room(lead), 'Original answer')
    const stale = buildPendingUserMessage({
      metadata: channelNoticeSender(teamId, start, 'Campaign'),
      renderedText: channelNotice(start),
      source: 'agent.resource',
    })

    expect((await request(teammate, at, 'PATCH', { paused: true })).status).toBe(403)
    expect(
      (await request(owner, `${direct}/agents/${lead}/group-pause`, 'PATCH', { paused: true }))
        .status,
    ).toBe(404)
    expect((await request(owner, at, 'PATCH', { paused: true })).status).toBe(204)

    expect((await room()).group).toBe(true)
    const listed = await request(teammate, `${group}/agents`)

    expect(((await listed.json()) as { agents: unknown[] }).agents[0]).toMatchObject({
      sessionId: lead,
      groupLead: true,
      groupPause: { paused: true },
    })
    expect((await withChannelPosts(lead, owner, [stale])).messages).toEqual([])
    expect(
      await postAsAgent(group, await room(lead), 'Work already started finished'),
    ).toBeDefined()

    expect((await say(group, '@Redação old client')).status).toBe(201)
    expect(
      (await say(group, 'Direct call', { botMentions: [{ id: lead, mode: 'wake' }] })).status,
    ).toBe(201)
    expect(
      (await say(group, 'Only mention', { botMentions: [{ id: lead, mode: 'reference' }] })).status,
    ).toBe(201)
    expect((await say(group, 'Reply from old client', { replyTo: quote })).status).toBe(201)
    expect(watched).toEqual([])

    expect((await say(group, '@Pesquisa can continue')).status).toBe(201)
    expect((await say(second, '@Redação in the other group')).status).toBe(201)
    expect((await say(direct, 'Direct conversation')).status).toBe(201)
    expect(watched).toEqual([peer, lead, lead])

    expect((await request(teammate, at)).status).toBe(403)
    const shown = await review()

    expect(shown.messages.map(({ text }) => text)).toEqual([
      'Reply from old client',
      'Direct call',
      '@Redação old client',
    ])
    await agentConversations().updateOne(
      { sessionId: group },
      { $set: { leadAgentSessionId: peer } },
    )
    expect(
      (await request(owner, at, 'PATCH', { paused: false, receipt: shown.receipt })).status,
    ).toBe(409)
    const latest = await review()

    await teams().updateOne(
      { _id: new ObjectId(teamId) },
      { $pull: { members: { userId: new ObjectId(owner) } } },
    )
    expect(
      (await request(owner, at, 'PATCH', { paused: false, receipt: latest.receipt })).status,
    ).toBe(403)
    await teams().updateOne(
      { _id: new ObjectId(teamId) },
      {
        $push: {
          members: { userId: new ObjectId(owner), role: 'EDITOR', joinedAt: new Date() },
        },
      },
    )
    expect(
      (await request(owner, at, 'PATCH', { paused: false, receipt: latest.receipt })).status,
    ).toBe(204)
    expect(watched).toEqual([peer, lead, lead])
    expect((await withChannelPosts(lead, owner, [stale])).messages).toEqual([])

    const active = await room()

    expect(active.groupBotPauses?.[lead]?.paused).toBeUndefined()
    const fresh = {
      ...stale,
      metadata: { ...stale.metadata!, groupPauseVersion: active.groupBotPauses?.[lead]?.version },
    }

    expect(wakeUpKey(fresh)).not.toBe(wakeUpKey(stale))
    expect((await say(group, '@Redação New request')).status).toBe(201)
    expect(watched).toEqual([peer, lead, lead, lead])
    const { messages } = await withChannelPosts(lead, owner, [fresh])

    expect(messages[0]?.renderedText).toContain('New request')
    expect(messages[0]?.renderedText).not.toContain('Direct call')

    expect((await request(owner, at, 'PATCH', { paused: true })).status).toBe(204)
    expect((await say(group, '@Redação Before leaving')).status).toBe(201)
    const beforeLeaving = await review()
    const oldReminder = {
      ...stale,
      metadata: {
        ...stale.metadata!,
        sender: { ...stale.metadata!.sender, id: `${REMINDER_SENDER_PREFIX}${group}` },
      },
    }

    expect((await request(owner, `${group}/agents/${lead}`, 'DELETE')).status).toBe(204)
    expect((await withChannelPosts(lead, owner, [stale, oldReminder])).messages).toEqual([])
    expect(
      (await request(owner, at, 'PATCH', { paused: false, receipt: beforeLeaving.receipt })).status,
    ).toBe(404)
    expect((await room()).groupBotPauses?.[lead]).toBeUndefined()
    expect((await request(owner, `${group}/agents`, 'POST', { sessionId: lead })).status).toBe(200)
    expect((await withChannelPosts(lead, owner, [stale, oldReminder])).messages).toEqual([])
    expect((await say(group, '@Redação After rejoining')).status).toBe(201)
    expect(watched).toEqual([peer, lead, lead, lead, lead])
  })
})
