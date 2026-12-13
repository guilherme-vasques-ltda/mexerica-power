// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { discordAgentThreads } from '@/lib/discord/store'
import { teams, users } from '@/lib/identity/shared'

import { botAudience } from './audience'

import type { AgentConversation } from '@/lib/agent/db/shared'

const now = new Date()
const created: { teams: ObjectId[]; users: ObjectId[]; teamIds: string[]; links: string[] } = {
  teams: [],
  users: [],
  teamIds: [],
  links: [],
}

async function person() {
  const id = new ObjectId()

  created.users.push(id)
  await users().insertOne({
    _id: id,
    name: 'Person',
    username: id.toHexString(),
    email: `${id.toHexString()}@example.invalid`,
    language: 'en',
    avatarURL: '',
    createdAt: now,
    updatedAt: now,
  })

  return id
}

/** A team, its owner and a Bot that speaks only in its private chat. */
async function setup() {
  const owner = await person()
  const team = new ObjectId()
  const teamId = team.toHexString()
  const userId = owner.toHexString()

  created.teams.push(team)
  created.teamIds.push(teamId)
  await teams().insertOne({
    _id: team,
    name: 'Plugins',
    avatarUrl: '',
    ownerID: owner,
    contactEmails: [],
    createdAt: now,
    updatedAt: now,
    members: [{ userId: owner, joinedAt: now, role: 'ADMINISTRATOR' }],
  })
  const row = (sessionId: string, extra: Partial<AgentConversation> = {}): AgentConversation => ({
    sessionId,
    userId,
    teamId,
    title: sessionId,
    firstMessage: '',
    createdAt: now,
    lastActiveAt: now,
    messageCount: 0,
    generalAccess: 'none',
    ...extra,
  })
  const bot = randomUUID()

  await agentConversations().insertMany([
    row(bot, { avatar: 'bot' }),
    row(randomUUID(), { kind: 'channel', agentSessionIds: [bot] }),
  ])
  const scope = { userId, teamId }
  const join = async () => {
    const colleague = await person()

    await teams().updateOne(
      { _id: team },
      { $push: { members: { userId: colleague, joinedAt: now, role: 'EDITOR' } } },
    )

    return colleague.toHexString()
  }
  const group = async (extra: Partial<AgentConversation> = {}) => {
    const id = randomUUID()

    await agentConversations().insertOne(
      row(id, { kind: 'channel', agentSessionIds: [bot], ...extra }),
    )

    return id
  }
  const change = (sessionId: string, set: Partial<AgentConversation>) =>
    agentConversations().updateOne({ sessionId }, { $set: set })

  return { scope, bot, row, join, group, change, audience: () => botAudience(scope, bot) }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Plugins • who reads a Bot’s chats', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    await connectDb()
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId: { $in: created.teamIds } })
    await teams().deleteMany({ _id: { $in: created.teams } })
    await users().deleteMany({ _id: { $in: created.users } })
    await discordAgentThreads().deleteMany({ sessionId: { $in: created.links } })
    await closeDb()
  })

  test('a one-person team may use team-wide chats; a second member makes them shared', async () => {
    const t = await setup()

    expect(await t.audience()).toBe('owner')
    await t.group({ generalAccess: 'reply' })
    expect(await t.audience()).toBe('owner')
    await t.join()
    expect(await t.audience()).toBe('people')
  })

  test('reads in the private chat, then a colleague joins a group with the Bot', async () => {
    const t = await setup()
    const colleague = await t.join()
    const group = await t.group()

    expect(await t.audience()).toBe('owner')
    await t.change(group, { participantIds: [colleague] })
    expect(await t.audience()).toBe('people')
    await t.change(group, { archivedAt: now })
    expect(await t.audience()).toBe('owner')
  })

  test('a colleague’s room or a colleague’s Bot count as other people', async () => {
    const t = await setup()
    const colleague = await t.join()
    const group = await t.group({ userId: colleague })

    expect(await t.audience()).toBe('people')
    const theirs = randomUUID()

    await agentConversations().insertOne(t.row(theirs, { avatar: 'bot', userId: colleague }))
    await t.change(group, { userId: t.scope.userId, agentSessionIds: [t.bot, theirs] })
    expect(await t.audience()).toBe('people')
    await t.change(theirs, { userId: t.scope.userId })
    expect(await t.audience()).toBe('owner')
  })

  test('an external channel refuses even in a one-person team', async () => {
    const t = await setup()
    const group = await t.group()

    created.links.push(group)
    await discordAgentThreads().insertOne({ sessionId: group } as never)
    expect(await t.audience()).toBe('external')
  })

  test('another person’s Bot, another team or a missing Bot never pass', async () => {
    const t = await setup()
    const colleague = await t.join()

    expect(await botAudience({ ...t.scope, userId: colleague }, t.bot)).toBe('people')
    expect(await botAudience({ ...t.scope, teamId: new ObjectId().toHexString() }, t.bot)).toBe(
      'people',
    )
    expect(await botAudience(t.scope, randomUUID())).toBe('people')
  })
})
