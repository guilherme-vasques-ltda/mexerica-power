import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { claimBotAvatar, getReadableConversation, setConversationAvatar } from '@/lib/agent/db'
import { restoreArchivedConversation, setConversationArchived } from '@/lib/agent/db/archive'
import { addChannelAgent, leaveChats, removeChannelAgent } from '@/lib/agent/db/bot-membership'
import { inviteConversationParticipants, setGeneralAccess } from '@/lib/agent/db/participants'
import { agentConversations } from '@/lib/agent/db/shared'
import { prepareThread } from '@/lib/agent/thread-delegation'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { addUserToTeam } from '@/lib/identity/teams'
import { bindSlackAgentThread } from '@/lib/slack/agent-bot/thread-binding'
import { eraseRows } from '@/mexerica/bot-deletion/rows'
import { channelRoutes } from '@/routes/agent/routes-channels'
import { conversationParticipantsRoutes } from '@/routes/agent/routes-conversation-participants'

import { markBots, pluginMarkedBots } from './private-bots'

import type { AgentConversation } from '@/lib/agent/db/shared'

const now = new Date()
const oldKey = config.byos.linear.encryptionKey
const refusal = { code: 'plugin_private_history' }
const actor = { source: 'user' as const }
const made = { users: [] as ObjectId[], teams: [] as ObjectId[] }

async function person() {
  const _id = new ObjectId()
  const id = _id.toHexString()

  made.users.push(_id)
  await users().insertOne({
    _id,
    name: 'Person',
    username: id,
    email: `${id}@example.invalid`,
    language: 'en',
    avatarURL: '',
    createdAt: now,
    updatedAt: now,
  })

  return id
}

async function setup({ alone = false } = {}) {
  const [owner, other, third] = [await person(), await person(), await person()]
  const team = new ObjectId()
  const teamId = team.toHexString()
  const member = (id: string, role: 'ADMINISTRATOR' | 'EDITOR') => ({
    userId: new ObjectId(id),
    joinedAt: now,
    role,
  })

  made.teams.push(team)
  await teams().insertOne({
    _id: team,
    name: 'History',
    avatarUrl: '',
    ownerID: new ObjectId(owner),
    contactEmails: [],
    createdAt: now,
    updatedAt: now,
    members: [
      member(owner, 'ADMINISTRATOR'),
      ...(alone ? [] : [member(other, 'EDITOR'), member(third, 'EDITOR')]),
    ],
  })
  const add = async (extra: Partial<AgentConversation> = {}) => {
    const sessionId = randomUUID()

    await agentConversations().insertOne({
      sessionId,
      userId: owner,
      teamId,
      title: 'conversation',
      firstMessage: '',
      createdAt: now,
      lastActiveAt: now,
      messageCount: 0,
      generalAccess: 'none',
      ...extra,
    })

    return sessionId
  }
  const mark = (id: string) => markBots({ teamId, userId: owner }, [id])
  const bot = async (marked = true, extra: Partial<AgentConversation> = {}) => {
    const id = await add({ avatar: 'base', ...extra })

    if (marked) await mark(id)

    return id
  }
  const chat = async (botId: string, extra: Partial<AgentConversation> = {}) => {
    const id = await add({ kind: 'channel', ...extra })

    await addChannelAgent(id, botId, owner)

    return id
  }
  const toTask = async (id: string) => {
    expect(await setConversationAvatar(id, null, owner)).toBe(true)
    await leaveChats(id, owner)
  }
  const invite = (id: string, who = other) =>
    inviteConversationParticipants(id, { id: owner, name: 'Owner' }, [who])
  const reads = async (id: string, who = other) =>
    (await getReadableConversation(id, who, teamId)) !== null
  const row = async (id: string) => agentConversations().findOne({ sessionId: id })
  const slack = (id: string) =>
    bindSlackAgentThread({
      slackWorkspaceId: 'T1',
      slackChannelId: `C-${id}`,
      slackThreadTs: '1.1',
      teamId,
      agentUserId: owner,
      sessionId: id,
    })

  return {
    owner,
    other,
    third,
    teamId,
    add,
    mark,
    bot,
    chat,
    toTask,
    invite,
    reads,
    row,
    slack,
  }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Plugins • private history stays private', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    config.byos.linear.encryptionKey = 'aa'.repeat(32)
    await connectDb()
  })
  afterAll(async () => {
    config.byos.linear.encryptionKey = oldKey
    const teamId = { $in: made.teams.map((id) => id.toHexString()) }

    await agentConversations().deleteMany({ teamId })
    await pluginMarkedBots().deleteMany({ teamId })
    await teams().deleteMany({ _id: { $in: made.teams } })
    await users().deleteMany({ _id: { $in: made.users } })
    await closeDb()
  })

  test('a marked Bot becomes a Task and back; only its owner reads it', async () => {
    const t = await setup()
    const id = await t.bot()

    await t.toTask(id)
    await expect(t.invite(id)).rejects.toMatchObject(refusal)
    await expect(setGeneralAccess(id, 'view')).rejects.toMatchObject(refusal)
    await expect(t.slack(id)).rejects.toMatchObject(refusal)
    expect(await t.reads(id)).toBe(false)
    expect(await t.reads(id, t.owner)).toBe(true)
    await setConversationArchived(id, true, actor)
    expect(await restoreArchivedConversation(id, actor)).toBe(true)
    expect(await claimBotAvatar(id, 'base', t.owner)).toBe(true)
  })

  test('grants from before it was a Bot do not come back with the Task', async () => {
    const t = await setup()
    const invited = await t.bot(true, { participantIds: [t.other] })
    const open = await t.bot(true, { generalAccess: undefined })

    for (const id of [invited, open]) {
      expect(await t.reads(id)).toBe(false)
      await t.toTask(id)
      expect(await t.reads(id)).toBe(false)
      expect(await t.reads(id, t.owner)).toBe(true)
    }
  })

  for (const [name, extra] of [
    ['a 1:1 chat', {}],
    ['a group only its owner reads', { group: true }],
  ] as const)
    test(`${name} stays private after the Bot leaves`, async () => {
      const t = await setup()
      const id = await t.chat(await t.bot(), extra)
      const [botId] = (await t.row(id))?.agentSessionIds ?? []

      expect((await removeChannelAgent(id, botId ?? ''))?.agentSessionIds).toEqual([])
      await expect(t.invite(id)).rejects.toMatchObject(refusal)
      await expect(setGeneralAccess(id, 'reply')).rejects.toMatchObject(refusal)
      await expect(t.slack(id)).rejects.toMatchObject(refusal)
      expect(await t.reads(id)).toBe(false)
      expect(await t.reads(id, t.owner)).toBe(true)
      // Its owner goes on using it, with a Bot of their own.
      expect(
        (await addChannelAgent(id, await t.bot(false), t.owner))?.agentSessionIds,
      ).toHaveLength(1)
      await expect(addChannelAgent(id, await t.bot(false), t.other)).rejects.toMatchObject(refusal)
    })

  test('a group the Bot leaves by becoming a Task stays private too', async () => {
    const t = await setup()
    const botId = await t.bot()
    const id = await t.chat(botId, { group: true })

    await t.toTask(botId)
    expect((await t.row(id))?.agentSessionIds).toEqual([])
    await expect(t.invite(id)).rejects.toMatchObject(refusal)
  })

  test('a chat already shared keeps its people and may still grow', async () => {
    const t = await setup()

    for (const extra of [
      { participantIds: [t.other] },
      { generalAccess: 'reply' as const },
      { participantIds: [t.other], generalAccess: 'reply' as const },
    ]) {
      // Marked only once inside, as when access is granted later.
      const botId = await t.bot(false)
      const id = await t.chat(botId, { group: true, ...extra })

      await t.mark(botId)
      await removeChannelAgent(id, botId)
      expect(await pluginMarkedBots().countDocuments({ _id: id })).toBe(0)
      expect(await t.row(id)).toMatchObject(extra)
      expect(await t.reads(id)).toBe(true)
      await t.invite(id, t.third)
      expect(await t.reads(id, t.third)).toBe(true)
    }
  })

  test('a Task shared before this keeps its people, takes no more, and can close', async () => {
    const t = await setup()
    const id = await t.add({ participantIds: [t.other], generalAccess: 'view' })

    await t.mark(id)
    expect(await t.reads(id)).toBe(true)
    await t.invite(id)
    await setGeneralAccess(id, 'view')
    await expect(t.invite(id, t.third)).rejects.toMatchObject(refusal)
    await setGeneralAccess(id, 'none')
    await expect(setGeneralAccess(id, 'view')).rejects.toMatchObject(refusal)
    expect(await t.reads(id)).toBe(true)
    expect(await t.reads(id, t.third)).toBe(false)
  })

  test('in a team of one, what the Bot leaves behind closes and nobody is kept from joining', async () => {
    const t = await setup({ alone: true })
    const botId = await t.bot()
    const id = await t.chat(botId, { group: true, generalAccess: 'reply' })
    const task = await t.bot()

    await expect(addUserToTeam(t.teamId, t.other)).rejects.toMatchObject({
      code: 'plugin_team_join_blocked',
    })
    await removeChannelAgent(id, botId)
    await t.toTask(task)
    await expect(setGeneralAccess(id, 'reply')).rejects.toMatchObject(refusal)
    await expect(setGeneralAccess(task, 'view')).rejects.toMatchObject(refusal)
    expect(await addUserToTeam(t.teamId, t.other)).toBe(true)
    expect(await t.reads(id)).toBe(false)
    expect(await t.reads(task)).toBe(false)
  })

  test('removing a Bot from a chat it is not in changes nothing there', async () => {
    const t = await setup()
    const botId = await t.bot()
    const id = await t.add({ kind: 'channel', group: true, userId: t.other })
    const app = new Hono()

    app.onError(errorHandler)
    app.use(async (c, next) => {
      c.set('userId' as never, t.owner as never)
      await next()
    })
    app.route('/', channelRoutes)
    const left = await app.request(`/conversations/${id}/agents/${botId}?teamId=${t.teamId}`, {
      method: 'DELETE',
    })

    expect(left.status).toBe(204)
    expect(await pluginMarkedBots().countDocuments({ _id: id })).toBe(0)
    await inviteConversationParticipants(id, { id: t.other, name: 'Other' }, [t.third])
    expect(await t.reads(id, t.third)).toBe(true)
    await setGeneralAccess(id, 'reply')
  })

  test('a chat of someone else stays theirs to share, however the Bot goes', async () => {
    const t = await setup()

    for (const leave of [
      (id: string, botId: string) => removeChannelAgent(id, botId),
      (_id: string, botId: string) => t.toTask(botId),
      (_id: string, botId: string) =>
        eraseRows({ _id: botId, teamId: t.teamId, userId: t.owner, sessionIds: [botId] } as never),
      async (_id: string, botId: string) => {
        await agentConversations().deleteOne({ sessionId: botId })
        await eraseRows({
          _id: botId,
          teamId: t.teamId,
          userId: t.owner,
          sessionIds: [botId],
        } as never)
      },
    ]) {
      const botId = await t.bot(false)
      // Its owner brought the Bot in, then left.
      const id = await t.add({
        kind: 'channel',
        group: true,
        userId: t.other,
        agentSessionIds: [botId],
      })

      await t.mark(botId)
      await leave(id, botId)
      expect((await t.row(id))?.agentSessionIds).toEqual([])
      expect(await pluginMarkedBots().countDocuments({ _id: id })).toBe(0)
      await inviteConversationParticipants(id, { id: t.other, name: 'Other' }, [t.third])
      expect(await t.reads(id, t.third)).toBe(true)
      await setGeneralAccess(id, 'reply')
    }
  })

  test('deleting the Bot keeps its owner’s own group private', async () => {
    const t = await setup()

    for (const [gone, marked] of [
      [false, true],
      [true, true],
      [true, false],
    ] as const) {
      const botId = await t.bot(marked)
      const id = await t.chat(botId, { group: true })

      // A plan counts as a mark, but names nobody.
      if (!marked)
        await db().collection('mexerica_coding_plans').insertOne({ teamId: t.teamId, botId })
      if (gone) await agentConversations().deleteOne({ sessionId: botId })
      await eraseRows({
        _id: botId,
        teamId: t.teamId,
        userId: t.owner,
        sessionIds: [botId],
      } as never)
      await expect(t.invite(id)).rejects.toMatchObject(refusal)
    }
  })

  test('an archived chat with a marked Bot takes nobody new, and can close', async () => {
    const t = await setup()
    const id = await t.chat(await t.bot(), { group: true })
    const plain = await t.chat(await t.bot(false), { group: true })

    for (const chat of [id, plain]) await setConversationArchived(chat, true, actor)
    await expect(t.invite(id)).rejects.toMatchObject({ code: 'plugin_private_bot' })
    await expect(setGeneralAccess(id, 'view')).rejects.toMatchObject({ code: 'plugin_private_bot' })
    await expect(addChannelAgent(id, await t.bot(false), t.other)).rejects.toMatchObject({
      code: 'plugin_private_bot',
    })
    await setGeneralAccess(id, 'none')
    expect(await t.reads(id)).toBe(false)
    expect(await t.reads(id, t.owner)).toBe(true)
    await t.invite(plain)
    await setGeneralAccess(plain, 'view')
    expect(await t.reads(plain)).toBe(true)

    // Shared before its Bot was marked: it keeps its people and can still close.
    const botId = await t.bot(false)
    const shared = await t.chat(botId, {
      group: true,
      participantIds: [t.other],
      generalAccess: 'view',
    })

    await t.mark(botId)
    await setConversationArchived(shared, true, actor)
    await t.invite(shared)
    await setGeneralAccess(shared, 'none')
    expect(await t.reads(shared)).toBe(true)
    await expect(t.invite(shared, t.third)).rejects.toMatchObject({ code: 'plugin_private_bot' })
  })

  test('someone new in the team does not read an archived chat only its owner read', async () => {
    const t = await setup({ alone: true })
    const open = { group: true as const, generalAccess: 'reply' as const }
    const id = await t.chat(await t.bot(), open)
    const plain = await t.chat(await t.bot(false), open)

    for (const chat of [id, plain]) await setConversationArchived(chat, true, actor)
    expect(await addUserToTeam(t.teamId, t.other)).toBe(true)
    expect(await t.reads(id)).toBe(false)
    expect(await t.reads(id, t.owner)).toBe(true)
    expect(await t.reads(plain)).toBe(true)

    // Already read by the team before its Bot was marked: nobody loses it.
    const botId = await t.bot(false)
    const shared = await t.chat(botId, open)

    await t.mark(botId)
    await setConversationArchived(shared, true, actor)
    expect(await addUserToTeam(t.teamId, t.third)).toBe(true)
    expect(await t.reads(shared)).toBe(true)
  })

  test('the 1:1 chat archived when the Bot becomes a Task stays with its owner', async () => {
    const t = await setup()
    const botId = await t.bot()
    const id = await t.chat(botId)
    const plainBot = await t.bot(false)
    const plain = await t.chat(plainBot)

    await t.toTask(botId)
    await t.toTask(plainBot)
    expect(await t.row(id)).toMatchObject({
      agentSessionIds: [botId],
      archivedAt: expect.any(Date),
    })
    // Archived, and again once its owner brings it back.
    for (const restore of [false, true]) {
      if (restore) expect(await restoreArchivedConversation(id, actor)).toBe(true)
      await expect(t.invite(id)).rejects.toMatchObject(refusal)
      await expect(setGeneralAccess(id, 'view')).rejects.toMatchObject(refusal)
      await expect(t.slack(id)).rejects.toMatchObject(refusal)
      await expect(addChannelAgent(id, await t.bot(false), t.other)).rejects.toMatchObject(refusal)
      expect(await t.reads(id)).toBe(false)
      expect(await t.reads(id, t.owner)).toBe(true)
    }
    await t.invite(plain)
    expect(await t.reads(plain)).toBe(true)

    // Open to a team of one: it closes before someone else joins.
    const alone = await setup({ alone: true })
    const lone = await alone.bot()
    const open = await alone.chat(lone, { generalAccess: 'reply' })

    await alone.toTask(lone)
    expect(await addUserToTeam(alone.teamId, alone.other)).toBe(true)
    expect(await alone.reads(open)).toBe(false)
    expect(await alone.reads(open, alone.owner)).toBe(true)
  })

  test('a Task a marked Bot creates starts with its owner alone', async () => {
    const t = await setup()
    const readers = { participantIds: [t.other], generalAccess: 'view' as const }
    const runtime = { agentRuntime: 'claude-code' as const }
    const helper = async (id: string) => {
      const source = (await t.row(id)) as AgentConversation
      const from = { userId: t.owner, teamId: t.teamId, sessionId: id, locale: 'en' }

      return (await prepareThread(from, source, 'work', 'Work', {})).threadId
    }
    const own = await helper(await t.bot(true, { ...readers, ...runtime }))

    expect(await t.reads(own)).toBe(false)
    expect(await t.reads(own, t.third)).toBe(false)
    expect(await t.reads(own, t.owner)).toBe(true)
    // As before: from a Bot that is not marked, and from a shared Task.
    for (const source of [
      await t.bot(false, { ...readers, ...runtime }),
      await t.add({ ...readers, ...runtime }),
    ])
      expect(await t.reads(await helper(source))).toBe(true)
  })

  test('a group still listing a marked Bot that is one no more takes nobody new', async () => {
    const t = await setup()

    for (const gone of [
      (id: string) => setConversationAvatar(id, null, t.owner),
      (id: string) => agentConversations().deleteOne({ sessionId: id }),
    ]) {
      const botId = await t.bot()
      const id = await t.chat(botId, { group: true })
      const plainBot = await t.bot(false)
      const plain = await t.chat(plainBot, { group: true })
      const sharedBot = await t.bot(false)
      const shared = await t.chat(sharedBot, { group: true, participantIds: [t.other] })

      await t.mark(sharedBot)
      for (const each of [botId, plainBot, sharedBot]) await gone(each)
      await expect(t.invite(id)).rejects.toMatchObject(refusal)
      await expect(setGeneralAccess(id, 'reply')).rejects.toMatchObject(refusal)
      await expect(addChannelAgent(id, await t.bot(false), t.other)).rejects.toMatchObject(refusal)
      await setGeneralAccess(id, 'none')
      expect(await t.reads(id)).toBe(false)
      expect(await t.reads(id, t.owner)).toBe(true)
      // The same as once the Bot has left: a chat without a mark, or already shared, may grow.
      for (const open of [plain, shared]) {
        await t.invite(open, t.third)
        expect(await t.reads(open, t.third)).toBe(true)
      }
    }
  })

  test('nothing changes for a Bot that is not marked', async () => {
    const t = await setup()
    const task = await t.bot(false, { participantIds: [t.other] })
    const botId = await t.bot(false)
    const id = await t.chat(botId)

    await t.toTask(task)
    expect(await t.reads(task)).toBe(true)
    await t.invite(task, t.third)
    await setGeneralAccess(task, 'view')
    await removeChannelAgent(id, botId)
    await t.invite(id)
    await setGeneralAccess(id, 'reply')
    await t.slack(id)
    expect(await t.reads(id)).toBe(true)
  })

  test('the app gets a refusal it can show, in the person’s language', async () => {
    const t = await setup()
    const id = await t.bot()

    await t.toTask(id)
    const app = new Hono()

    app.onError(errorHandler)
    app.use(async (c, next) => {
      c.set('userId' as never, t.owner as never)
      await next()
    })
    app.route('/', conversationParticipantsRoutes)
    const send = (path: string, method: string, body: object) =>
      app.request(`/conversations/${id}/${path}?teamId=${t.teamId}`, {
        method,
        headers: { 'content-type': 'application/json', 'x-atlas-locale': 'pt-BR' },
        body: JSON.stringify({ teamId: t.teamId, ...body }),
      })

    for (const refused of [
      await send('participants', 'POST', { userIds: [t.other] }),
      await send('access', 'PATCH', { generalAccess: 'view' }),
    ]) {
      expect(refused.status).toBe(409)
      expect(await refused.json()).toMatchObject({
        error: { ...refusal, message: expect.stringContaining('comece uma conversa nova') },
      })
    }
    expect((await send('access', 'PATCH', { generalAccess: 'none' })).status).toBe(200)
  })

  test('deleting the Bot leaves no mark for the chats deleted with it', async () => {
    const t = await setup()
    const botId = await t.bot()
    const id = await t.chat(botId)
    const { _id, ...bot } = (await t.row(botId)) as AgentConversation

    expect(_id).toBeDefined()
    await eraseRows({
      _id: botId,
      teamId: t.teamId,
      userId: t.owner,
      sessionIds: [bot.sessionId, id],
    } as never)
    expect(await pluginMarkedBots().countDocuments({ _id: { $in: [botId, id] } })).toBe(0)
  })
})
