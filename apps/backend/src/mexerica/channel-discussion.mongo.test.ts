import { afterAll, beforeAll, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { hasChannelWake, openChannelDiscussion, takeChannelHandoff } from './channel-discussion'

import type { AgentConversation } from '@/lib/agent/db/shared'

const run = new ObjectId().toHexString()
const channel: AgentConversation = {
  kind: 'channel',
  sessionId: `room-${run}`,
  userId: `person-${run}`,
  teamId: `team-${run}`,
  title: 'Channel',
  firstMessage: '',
  agentSessionIds: ['agent-a', 'agent-b', 'agent-c'],
  messageCount: 0,
  createdAt: new Date(),
  lastActiveAt: new Date(),
}
const scope = { sessionId: channel.sessionId, userId: channel.userId }

const posted = (index: number, type: 'agent' | 'user', id: string) =>
  agentMessages().insertOne({
    ...scope,
    index,
    messageId: `post-${String(index)}`,
    role: 'user',
    parts: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    metadata: {
      version: 1,
      sender: { id, type, displayName: id },
      source: type === 'agent' ? 'agent.thread' : 'nuphos',
      ...(type === 'agent' ? { sourceSessionId: id } : {}),
      sentAt: new Date().toISOString(),
    },
  })

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) await connectDb()
})
afterAll(async () => {
  if (!process.env.TEST_MONGODB_URI) return
  await agentMessages().deleteMany(scope)
  await agentConversations().deleteOne(scope)
  await closeDb()
})

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'MongoDB admits two of three simultaneous handoffs and pauses at most once',
  async () => {
    await agentConversations().insertOne(channel)
    await posted(0, 'user', channel.userId)
    await openChannelDiscussion(channel, 'post-0')
    await agentConversations().updateOne(scope, {
      $set: { agentReadIndex: { 'agent-a': 0, 'agent-b': 0, 'agent-c': 0 } },
    })
    for (const [index, id] of channel.agentSessionIds!.entries())
      await posted(index + 1, 'agent', id)

    const allowed = await Promise.all(
      channel.agentSessionIds!.map((id) => takeChannelHandoff(channel, id)),
    )

    expect(allowed.filter(Boolean)).toHaveLength(2)
    const former = (await agentConversations().findOne(scope))!

    expect(former.timelineEvents).toHaveLength(1)
    expect(former.timelineEvents?.[0]).toMatchObject({ kind: 'agents_paused', turns: 2 })
    expect(await takeChannelHandoff(channel, 'agent-a')).toBe(false)

    await posted(4, 'agent', 'agent-a')
    expect(hasChannelWake(former, [{ index: 4, sender: { type: 'agent' } }])).toBe(false)

    await posted(5, 'user', channel.userId)
    await openChannelDiscussion(channel, 'post-5')
    await openChannelDiscussion(channel, 'post-0')
    expect((await agentConversations().findOne(scope))?.mexericaDiscussion).toMatchObject({
      token: 5,
      handoffs: 0,
    })

    await agentConversations().updateOne(scope, {
      $set: { agentReadIndex: { 'agent-a': 5, 'agent-b': 5, 'agent-c': 5 } },
    })
    await posted(6, 'agent', 'agent-b')
    expect(await takeChannelHandoff(channel, 'agent-b')).toBe(true)
    await posted(7, 'agent', 'agent-a')
    await posted(8, 'agent', 'agent-c')
    expect(await takeChannelHandoff(channel, 'agent-c')).toBe(true)
    expect(await takeChannelHandoff(channel, 'agent-a')).toBe(false)
    // Agent C will not see its own later post on reconnect. Post 7 was never admitted.
    const discussion = (await agentConversations().findOne(scope))!

    expect(hasChannelWake(discussion, [{ index: 7, sender: { type: 'agent' } }])).toBe(false)
  },
)
