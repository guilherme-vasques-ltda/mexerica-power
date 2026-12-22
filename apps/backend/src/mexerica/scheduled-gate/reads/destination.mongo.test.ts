// Where a reads gate may wake the Bot, against a real MongoDB: the owner's private app Task, with no
// outside channel or bridge linked to it, however the link is stored. Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { closeDb, connectDb } from '@/lib/db'
import { discordAgentThreads } from '@/lib/discord/store'
import { slackAgentThreads } from '@/lib/slack/agent-bot/collections'

import { liveDestinationPrivate } from './destination'

const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const run = new ObjectId().toHexString()
const at = new Date('2026-12-21T10:30:00.000Z')
const ids = {
  own: `own-${run}`,
  slack: `slack-${run}`,
  discord: `discord-${run}`,
  fromBot: `bot-${run}`,
}

const task = (sessionId: string, extra: Record<string, unknown> = {}) => ({
  sessionId,
  userId,
  teamId,
  kind: undefined,
  generalAccess: 'none' as const,
  metadata: { source: 'app' },
  title: 'x',
  firstMessage: '',
  messageCount: 1,
  agentSessionIds: [],
  createdAt: at,
  lastActiveAt: at,
  ...extra,
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('a destination a reads gate may wake', () => {
  beforeAll(async () => {
    await connectDb()
    await agentConversations().insertMany([
      task(ids.own),
      task(ids.slack),
      task(ids.discord),
      task(ids.fromBot, { metadata: { source: 'agent.thread' } }),
    ] as never)
    await slackAgentThreads().insertOne({ sessionId: ids.slack, teamId } as never)
    await discordAgentThreads().insertOne({ sessionId: ids.discord, teamId } as never)
  })
  afterAll(async () => {
    const sessionIds = Object.values(ids)

    await agentConversations().deleteMany({ sessionId: { $in: sessionIds } })
    await slackAgentThreads().deleteMany({ sessionId: { $in: sessionIds } })
    await discordAgentThreads().deleteMany({ sessionId: { $in: sessionIds } })
    await closeDb()
  })

  test('the owner’s own private Task is accepted', async () => {
    expect(await liveDestinationPrivate(userId, teamId, ids.own)).toBe(true)
  })

  test('a Task an outside channel or a bridge is linked to is refused, flag or no flag', async () => {
    expect(await liveDestinationPrivate(userId, teamId, ids.slack)).toBe(false)
    expect(await liveDestinationPrivate(userId, teamId, ids.discord)).toBe(false)
  })

  test('a Task that did not start in the app, and a missing one, are refused', async () => {
    expect(await liveDestinationPrivate(userId, teamId, ids.fromBot)).toBe(false)
    expect(await liveDestinationPrivate(userId, teamId, `missing-${run}`)).toBe(false)
    expect(await liveDestinationPrivate(userId, teamId, undefined)).toBe(false)
  })
})
