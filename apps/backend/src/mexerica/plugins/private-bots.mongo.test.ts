// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { restoreArchivedConversation, setConversationArchived } from '@/lib/agent/db/archive'
import { addChannelAgent } from '@/lib/agent/db/bot-membership'
import { inviteConversationParticipants, setGeneralAccess } from '@/lib/agent/db/participants'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'
import * as email from '@/lib/email'
import { errorHandler } from '@/lib/errors'
import { addUserToTeam } from '@/lib/identity/teams'
import { teamInvitations } from '@/models'
import { registerTeamInvitationRoutes } from '@/routes/teams/invitations'
import { teams, users } from '@/lib/identity/shared'
import { bringExternalChatBot } from '@/lib/slack/external-chats'
import { bindSlackAgentThread } from '@/lib/slack/agent-bot/thread-binding'

import {
  guardTeamInvite,
  markBots,
  markedBots,
  pluginJoinNotices,
  pluginMarkedBots,
  teamWideMarkedRooms,
} from './private-bots'

import type { AgentConversation } from '@/lib/agent/db/shared'

const now = new Date()
const oldKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const oldConfigKey = config.byos.linear.encryptionKey
const made = {
  users: [] as ObjectId[],
  teams: [] as ObjectId[],
  teamIds: [] as string[],
  bots: [] as string[],
}
const refusal = { code: 'plugin_private_bot' }
const actor = { source: 'user' as const }

async function person() {
  const id = new ObjectId()

  made.users.push(id)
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

async function setup() {
  const ownerId = await person()
  const team = new ObjectId()
  const teamId = team.toHexString()
  const owner = ownerId.toHexString()

  made.teams.push(team)
  made.teamIds.push(teamId)
  await teams().insertOne({
    _id: team,
    name: 'Plugins',
    avatarUrl: '',
    ownerID: ownerId,
    contactEmails: [],
    createdAt: now,
    updatedAt: now,
    members: [{ userId: ownerId, joinedAt: now, role: 'ADMINISTRATOR' }],
  })
  const row = (extra: Partial<AgentConversation> = {}): AgentConversation => ({
    sessionId: randomUUID(),
    userId: owner,
    teamId,
    title: 'room',
    firstMessage: '',
    createdAt: now,
    lastActiveAt: now,
    messageCount: 0,
    generalAccess: 'none',
    ...extra,
  })
  const bot = async (marked: boolean) => {
    const doc = row({ avatar: 'bot' })

    made.bots.push(doc.sessionId)
    await agentConversations().insertOne(doc)
    if (marked) await markBots({ teamId, userId: owner }, [doc.sessionId])

    return doc.sessionId
  }
  const room = async (extra: Partial<AgentConversation> = {}) => {
    const doc = row({ kind: 'channel', group: true, ...extra } as Partial<AgentConversation>)

    await agentConversations().insertOne(doc)

    return doc.sessionId
  }
  const colleague = async () => {
    const id = await person()

    await teams().updateOne(
      { _id: team },
      { $push: { members: { userId: id, joinedAt: now, role: 'EDITOR' } } },
    )

    return id.toHexString()
  }

  return { owner, teamId, bot, room, colleague }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'Plugins • a Bot that read plugin data stays private',
  () => {
    beforeAll(async () => {
      if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
        throw new Error('Use an isolated test database')
      process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'aa'.repeat(32)
      config.byos.linear.encryptionKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
      await connectDb()
    })
    afterAll(async () => {
      if (oldKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
      else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = oldKey
      config.byos.linear.encryptionKey = oldConfigKey
      await agentConversations().deleteMany({ teamId: { $in: made.teamIds } })
      await teams().deleteMany({ _id: { $in: made.teams } })
      await users().deleteMany({ _id: { $in: made.users } })
      await pluginMarkedBots().deleteMany({ _id: { $in: made.bots } })
      await db()
        .collection('mexerica_coding_connections')
        .deleteMany({ teamId: { $in: made.teamIds } })
      await db()
        .collection('mexerica_coding_plans')
        .deleteMany({ teamId: { $in: made.teamIds } })
      await closeDb()
    })

    test('a mark, a current grant or project view, or a plan all count; nothing else does', async () => {
      const t = await setup()
      const [marked, granted, viewer, planned, plain] = await Promise.all([
        t.bot(true),
        t.bot(false),
        t.bot(false),
        t.bot(false),
        t.bot(false),
      ])

      await db()
        .collection('mexerica_coding_connections')
        .insertOne({
          teamId: t.teamId,
          userId: t.owner,
          connection: { grants: { [granted]: 'status' }, overview: [viewer] },
        })
      await db().collection('mexerica_coding_plans').insertOne({ teamId: t.teamId, botId: planned })
      expect(await markedBots([marked, granted, viewer, planned, plain])).toEqual(
        new Set([marked, granted, viewer, planned]),
      )
    })

    test('a marked Bot cannot join a room with someone else; an unmarked one can', async () => {
      const t = await setup()
      const other = await t.colleague()
      const shared = await t.room({ participantIds: [other] })

      await expect(addChannelAgent(shared, await t.bot(true))).rejects.toMatchObject(refusal)
      await addChannelAgent(shared, await t.bot(false))
      const mine = await t.room()

      await addChannelAgent(mine, await t.bot(true))
      // Added by someone else, the Bot becomes a guest: that room is not its owner's.
      await expect(addChannelAgent(mine, await t.bot(true), other)).rejects.toMatchObject(refusal)
    })

    test('nobody else can be invited to a marked Bot’s room', async () => {
      const t = await setup()
      const other = await t.colleague()
      const room = await t.room({ agentSessionIds: [await t.bot(true)] })
      const by = { id: t.owner, name: 'Owner' }

      await expect(inviteConversationParticipants(room, by, [other])).rejects.toMatchObject(refusal)
      await inviteConversationParticipants(room, by, [t.owner])
      const free = await t.room({ agentSessionIds: [await t.bot(false)] })

      await inviteConversationParticipants(free, by, [other])
    })

    test('a room opens to the team only while the team is its owner alone', async () => {
      const t = await setup()
      const room = await t.room({ agentSessionIds: [await t.bot(true)] })

      await setGeneralAccess(room, 'reply')
      await setGeneralAccess(room, 'none')
      await t.colleague()
      await expect(setGeneralAccess(room, 'reply')).rejects.toMatchObject(refusal)
    })

    test('an archived room with someone else stays archived', async () => {
      const t = await setup()
      const other = await t.colleague()
      const bot = await t.bot(true)
      const room = await t.room({
        agentSessionIds: [bot],
        participantIds: [other],
        archivedAt: now,
      })

      await expect(restoreArchivedConversation(room, actor)).rejects.toMatchObject(refusal)
      await expect(setConversationArchived(room, false, actor)).rejects.toMatchObject(refusal)
      expect((await agentConversations().findOne({ sessionId: room }))?.archivedAt).toBeDefined()
      const alone = await t.room({ agentSessionIds: [bot], archivedAt: now })

      expect(await restoreArchivedConversation(alone, actor)).toBe(true)
    })

    test('no external channel for a marked Bot', async () => {
      const t = await setup()
      const chat = await t.room({ external: 'slack' } as Partial<AgentConversation>)
      const bot = await t.bot(true)

      await expect(bringExternalChatBot(chat, bot, t.owner)).rejects.toMatchObject(refusal)
      await expect(
        bindSlackAgentThread({
          slackWorkspaceId: 'T1',
          slackChannelId: 'C1',
          slackThreadTs: '1.1',
          teamId: t.teamId,
          agentUserId: t.owner,
          sessionId: bot,
        }),
      ).rejects.toMatchObject(refusal)
      const room = await t.room({ agentSessionIds: [bot] })

      await expect(
        bindSlackAgentThread({
          slackWorkspaceId: 'T1',
          slackChannelId: 'C1',
          slackThreadTs: '1.2',
          teamId: t.teamId,
          agentUserId: t.owner,
          sessionId: room,
        }),
      ).rejects.toMatchObject(refusal)
    })

    test('without the plugin key, guards keep running once any Bot was marked', async () => {
      const t = await setup()
      const other = await t.colleague()
      const bot = await t.bot(false)
      const room = await t.room({ agentSessionIds: [bot] })
      const key = config.byos.linear.encryptionKey
      const marks = await pluginMarkedBots().find({}).toArray()
      const by = { id: t.owner, name: 'Owner' }

      await db()
        .collection('mexerica_coding_connections')
        .insertOne({
          teamId: t.teamId,
          userId: t.owner,
          connection: { grants: { [bot]: 'status' } },
        })
      delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
      config.byos.linear.encryptionKey = undefined
      try {
        await pluginMarkedBots().deleteMany({})
        await inviteConversationParticipants(room, by, [other])
        await agentConversations().updateOne({ sessionId: room }, { $set: { participantIds: [] } })
        await markBots({ teamId: t.teamId, userId: t.owner }, [await t.bot(false)])
        await expect(inviteConversationParticipants(room, by, [other])).rejects.toMatchObject(
          refusal,
        )
      } finally {
        process.env.LINEAR_TOKEN_ENCRYPTION_KEY = key
        config.byos.linear.encryptionKey = key
        if (marks.length)
          await pluginMarkedBots()
            .insertMany(marks)
            .catch(() => {})
      }
    })

    test('the team owner gets one notice a day, however many tries', async () => {
      const t = await setup()

      await t.room({ agentSessionIds: [await t.bot(true)], generalAccess: 'reply' })
      const configured = spyOn(email, 'isEmailConfigured').mockReturnValue(true)
      const sent = spyOn(email, 'sendEmail').mockResolvedValue()

      try {
        for (let i = 0; i < 3; i++)
          await expect(
            addUserToTeam(t.teamId, (await person()).toHexString()),
          ).rejects.toMatchObject({
            code: 'plugin_team_join_blocked',
          })
        expect(sent).toHaveBeenCalledTimes(1)
      } finally {
        configured.mockRestore()
        sent.mockRestore()
        await pluginJoinNotices().deleteMany({ teamId: t.teamId })
      }
    })

    const manyRooms = async (t: Awaited<ReturnType<typeof setup>>, bot: string) => {
      await agentConversations().insertMany(
        Array.from({ length: 1001 }, () => ({
          sessionId: randomUUID(),
          userId: t.owner,
          teamId: t.teamId,
          title: 'room',
          firstMessage: '',
          createdAt: now,
          lastActiveAt: now,
          messageCount: 0,
          kind: 'channel' as const,
          generalAccess: 'reply' as const,
          agentSessionIds: [bot],
        })),
      )
    }

    test('past a thousand team-wide rooms, joining waits rather than guessing', async () => {
      const t = await setup()

      await manyRooms(t, await t.bot(false))
      expect((await teamWideMarkedRooms(t.teamId)).length).toBeGreaterThan(1000)
    })

    test('with plugins off, past a thousand rooms only a team with a mark of its own waits', async () => {
      const [marked, granted, planned, teamless, plain] = await Promise.all([
        setup(),
        setup(),
        setup(),
        setup(),
        setup(),
      ])

      await marked.bot(true)
      await db()
        .collection('mexerica_coding_connections')
        .insertOne({ teamId: granted.teamId, userId: granted.owner, connection: { grants: {} } })
      await db()
        .collection('mexerica_coding_plans')
        .insertOne({ teamId: planned.teamId, botId: randomUUID() })
      const loose = await teamless.bot(false)

      await markBots({ teamId: '', userId: teamless.owner }, [loose])
      for (const t of [marked, granted, planned, plain]) await manyRooms(t, await t.bot(false))
      await manyRooms(teamless, loose)
      const key = config.byos.linear.encryptionKey

      config.byos.linear.encryptionKey = ''
      try {
        for (const t of [marked, granted, planned, teamless]) {
          await expect(guardTeamInvite(t.teamId)).rejects.toMatchObject({
            code: 'plugin_team_invite_blocked',
          })
          await expect(
            addUserToTeam(t.teamId, (await person()).toHexString()),
          ).rejects.toMatchObject({ code: 'plugin_team_join_blocked' })
        }
        await guardTeamInvite(plain.teamId)
        expect(await addUserToTeam(plain.teamId, (await person()).toHexString())).toBe(true)
      } finally {
        config.byos.linear.encryptionKey = key
      }
    })

    test('joining the team waits while a team-wide room holds a marked Bot', async () => {
      const t = await setup()
      const bot = await t.bot(true)
      const room = await t.room({ agentSessionIds: [bot], generalAccess: 'reply' })
      const newcomer = await person()

      expect(await teamWideMarkedRooms(t.teamId)).toHaveLength(1)
      await expect(addUserToTeam(t.teamId, newcomer.toHexString())).rejects.toMatchObject({
        code: 'plugin_team_join_blocked',
      })
      await agentConversations().updateOne({ sessionId: room }, { $set: { archivedAt: now } })
      expect(await teamWideMarkedRooms(t.teamId)).toHaveLength(0)
      expect(await addUserToTeam(t.teamId, newcomer.toHexString())).toBe(true)
    })

    test('the invitation is refused when it is sent, saying what to do', async () => {
      const t = await setup()
      const room = await t.room({ agentSessionIds: [await t.bot(true)], generalAccess: 'reply' })
      const app = new Hono()

      app.onError(errorHandler)
      app.use(async (c, next) => {
        c.set('teamId' as never, t.teamId as never)
        c.set('teamRole' as never, 'ADMINISTRATOR' as never)
        c.set('userId' as never, t.owner as never)
        c.set('team' as never, { name: 'Plugins' } as never)
        await next()
      })
      registerTeamInvitationRoutes(app as never)
      const invite = () =>
        app.request('/invitations', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ inviteeEmail: `${randomUUID()}@example.com` }),
        })
      const refused = await invite()

      expect(refused.status).toBe(409)
      expect(JSON.stringify(await refused.json())).toContain('plugin_team_invite_blocked')
      expect(await teamInvitations().countDocuments({ teamId: new ObjectId(t.teamId) })).toBe(0)
      await agentConversations().updateOne({ sessionId: room }, { $set: { generalAccess: 'none' } })
      expect((await invite()).status).toBeLessThan(300)
      await teamInvitations().deleteMany({ teamId: new ObjectId(t.teamId) })
    })
  },
)
