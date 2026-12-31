// MEP-1662: an agent token or an agent run may not share its person's conversations or computer,
// nor reach their reminders in another team. Real MongoDB and the real auth middleware.
// Runs when TEST_MONGODB_URI is set.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { agentDevices } from '@/lib/agent/devices/store'
import { reminders, setupReminderIndexes } from '@/lib/agent/reminders'
import * as runAdmission from '@/lib/agent/run-admission'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { cliTokens, mintCliToken, revokeCliToken } from '@/lib/identity/cli-tokens'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { signNuphosToken } from '@/lib/identity/token'
import { getSlackUserMapping, upsertSlackUserMapping } from '@/lib/slack/agent-bot'
import { slackUserMappings } from '@/lib/slack/agent-bot/collections'
import { agent } from '@/routes/agent'
import { agentRemindersRoutes } from '@/routes/agent-reminders'
import { larkRoutes } from '@/routes/lark'
import { slackRoutes } from '@/routes/slack'
import { teamsRoutes } from '@/routes/teams'

const id = () => new ObjectId().toHexString()
const owner = id()
const mate = id()
const teamA = id()
const teamB = id()
const people = [owner, mate]
const now = new Date()
const task = crypto.randomUUID()
const bot = crypto.randomUUID()
const chat = crypto.randomUUID()
const taskB = crypto.randomUUID()
const sessions = [task, bot, chat, taskB]
const home = 'home-computer'
const work = 'work-computer'
const tokens = { person: '', personal: '', agent: '', run: '' }
let agentTokenId = ''
let reminderA = ''
let reminderB = ''

const app = new Hono()
  .route('/agent/reminders', agentRemindersRoutes)
  .route('/agent', agent)
  .route('/slack', slackRoutes)
  .route('/lark', larkRoutes)
  .route('/teams', teamsRoutes)
  .onError(errorHandler)

const call = (as: keyof typeof tokens, method: string, path: string, body?: object) =>
  request(as, method, `/agent${path}`, body)

async function request(as: keyof typeof tokens, method: string, path: string, body?: object) {
  const response = await app.request(path, {
    method,
    headers: { authorization: `Bearer ${tokens[as]}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const json = (await response.json().catch(() => null)) as {
    error?: { code?: string }
    reminders?: { id: string }[]
  } | null

  return { status: response.status, code: json?.error?.code, json }
}

const grantees = async (deviceId: string) =>
  (await agentDevices().findOne({ userId: owner, deviceId }))?.access?.flatMap((g) => g.userIds) ??
  []
const stored = (sessionId: string) => agentConversations().findOne({ sessionId })
const move = (as: keyof typeof tokens, grantComputerUse?: boolean) =>
  call(as, 'POST', `/conversations/${task}/runtime${query}`, {
    runtimeId: `local_${owner}_${work}`,
    ...(grantComputerUse === undefined ? {} : { grantComputerUse }),
  })
const query = `?teamId=${teamA}`
const publicBots = config.mexericaPublicBots.enabled
const claim = spyOn(runAdmission, 'claimAgentRunForSession')
const LINK_STARTS = [
  '/lark/pair-code',
  `/teams/${teamA}/discord-installations/start-link`,
  `/teams/${teamA}/discord-installations/start-oauth`,
  `/teams/${teamA}/slack-installations/start-oauth`,
]
const REFUSED = { status: 403, code: 'cli_token_forbidden' }

describe.skipIf(!process.env.TEST_MONGODB_URI)('a token that acts for a person', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    config.mexericaPublicBots.enabled = true
    // A move claims the conversation in Redis, which this suite runs without.
    claim.mockResolvedValue(() => {})
    await setupReminderIndexes()
    await users().insertMany(
      people.map((userId) => ({
        _id: new ObjectId(userId),
        name: userId,
        username: userId,
        email: `${userId}@example.invalid`,
        language: 'en',
        avatarURL: '',
        createdAt: now,
        updatedAt: now,
      })),
    )
    await teams().insertMany(
      [teamA, teamB].map((teamId) => ({
        _id: new ObjectId(teamId),
        name: 'Test',
        avatarUrl: '',
        ownerID: new ObjectId(owner),
        contactEmails: [],
        createdAt: now,
        updatedAt: now,
        members: people.map((userId) => ({
          userId: new ObjectId(userId),
          role: 'ADMINISTRATOR' as const,
          joinedAt: now,
        })),
      })),
    )
    tokens.person = await createUserSession(owner)
    tokens.run = signNuphosToken(owner, 600)
    tokens.personal = (await mintCliToken({ kind: 'personal', userId: owner, name: 'cli' })).token
  })

  beforeEach(async () => {
    const minted = await mintCliToken({ kind: 'agent', userId: owner, teamId: teamA, name: 'key' })

    tokens.agent = minted.token
    agentTokenId = minted.principal.id
    await agentDevices().insertMany(
      [home, work].map((deviceId) => ({
        userId: owner,
        deviceId,
        label: deviceId,
        platform: 'darwin',
        allowLocalExec: true,
        createdAt: now,
        updatedAt: now,
      })),
    )
    await runtimePresenceStore().put(owner, work, {
      conn: 'work',
      seenAt: Date.now(),
      status: { agents: { 'claude-code': { cli: { installed: true, loggedIn: true } } } } as never,
    })
    const row = {
      userId: owner,
      teamId: teamA,
      title: 'private',
      firstMessage: 'hi',
      messageCount: 0,
      generalAccess: 'none',
      createdAt: now,
      lastActiveAt: now,
    }

    await agentConversations().insertMany([
      { ...row, sessionId: task, runtimeId: `local_${owner}_${home}` },
      { ...row, sessionId: bot, avatar: 'robot' },
      { ...row, sessionId: chat, kind: 'channel', group: true },
      { ...row, sessionId: taskB, teamId: teamB },
    ] as never)
    const reminder = {
      userId: owner,
      text: 'private words',
      dueAt: new Date(Date.now() + 3_600_000),
      timeZone: 'UTC',
      status: 'pending' as const,
      attempts: 0,
      nextAttemptAt: new Date(Date.now() + 3_600_000),
      createdAt: now,
    }
    const a = new ObjectId()
    const b = new ObjectId()

    await reminders().insertMany([
      { ...reminder, _id: a, teamId: teamA, sessionId: task },
      { ...reminder, _id: b, teamId: teamB, sessionId: taskB, dedupeKey: 'daily' },
    ])
    reminderA = a.toHexString()
    reminderB = b.toHexString()
  })

  afterEach(async () => {
    await reminders().deleteMany({ userId: owner })
    await agentConversations().deleteMany({ sessionId: { $in: sessions } })
    await agentDevices().deleteMany({ userId: owner })
    await cliTokens().deleteMany({ userId: owner, kind: 'agent' })
    await slackUserMappings().deleteMany({ teamId: teamA })
  })

  afterAll(async () => {
    config.mexericaPublicBots.enabled = publicBots
    claim.mockRestore()
    await cliTokens().deleteMany({ userId: owner })
    await userSessions().deleteMany({ userId: owner })
    await teams().deleteMany({ _id: { $in: [teamA, teamB].map((t) => new ObjectId(t)) } })
    await users().deleteMany({ _id: { $in: people.map((p) => new ObjectId(p)) } })
    await closeDb()
  })

  for (const as of ['agent', 'run'] as const) {
    test(`${as}: cannot invite a teammate, with or without use of the computer`, async () => {
      for (const grantComputerUse of [true, false, undefined])
        expect(
          await call(as, 'POST', `/conversations/${task}/participants${query}`, {
            userIds: [mate],
            grantComputerUse,
          }),
        ).toMatchObject(REFUSED)
      expect(await grantees(home)).toEqual([])
      expect((await stored(task))?.participantIds ?? []).toEqual([])
    })

    test(`${as}: cannot remove someone the person invited`, async () => {
      await agentConversations().updateOne(
        { sessionId: task },
        { $set: { participantIds: [mate] } },
      )
      expect(
        await call(as, 'DELETE', `/conversations/${task}/participants/${mate}${query}`),
      ).toMatchObject(REFUSED)
      expect((await stored(task))?.participantIds).toEqual([mate])
    })

    test(`${as}: cannot open the conversation to the team, in its own team or another`, async () => {
      for (const [sessionId, teamId] of [
        [task, teamA],
        [taskB, teamB],
      ] as const) {
        expect(
          await call(as, 'PATCH', `/conversations/${sessionId}/access?teamId=${teamId}`, {
            generalAccess: 'view',
          }),
        ).toMatchObject(REFUSED)
        expect((await stored(sessionId))?.generalAccess).toBe('none')
      }
    })

    test(`${as}: cannot make a Bot public`, async () => {
      expect(
        await call(as, 'PATCH', `/conversations/${bot}/visibility${query}`, { public: true }),
      ).toMatchObject(REFUSED)
      expect((await stored(bot))?.public).toBeUndefined()
    })

    test(`${as}: cannot let teammates use the team MCP servers of a Bot`, async () => {
      expect(
        await call(as, 'PATCH', `/conversations/${bot}/visibility${query}`, {
          teammatesMcp: true,
        }),
      ).toMatchObject(REFUSED)
      expect((await stored(bot))?.teammatesMcp).toBeUndefined()
    })

    test(`${as}: cannot bring a Bot into a chat`, async () => {
      expect(
        await call(as, 'POST', `/conversations/${chat}/agents${query}`, { sessionId: bot }),
      ).toMatchObject(REFUSED)
      expect((await stored(chat))?.agentSessionIds ?? []).toEqual([])
    })

    test(`${as}: cannot give use of another computer by moving the conversation to it`, async () => {
      await agentConversations().updateOne(
        { sessionId: task },
        { $set: { participantIds: [mate] } },
      )
      expect(await move(as, true)).toMatchObject(REFUSED)
      expect(await grantees(work)).toEqual([])
      expect((await stored(task))?.runtimeId).toBe(`local_${owner}_${home}`)
    })

    test(`${as}: still moves the conversation without giving anyone use of the computer`, async () => {
      await agentConversations().updateOne(
        { sessionId: task },
        { $set: { participantIds: [mate] } },
      )
      expect((await move(as)).status).toBe(200)
      expect(await grantees(work)).toEqual([])
    })

    test(`${as}: cannot create a Bot already public, only a private one`, async () => {
      expect(
        await call(as, 'POST', '/bots', { teamId: teamA, title: 'Open', public: true }),
      ).toMatchObject(REFUSED)
      expect(await agentConversations().countDocuments({ userId: owner, title: 'Open' })).toBe(0)
      const made = await call(as, 'POST', '/bots', { teamId: teamA, title: 'Closed' })
      const row = await agentConversations().findOneAndDelete({ userId: owner, title: 'Closed' })

      expect(made.status).toBe(201)
      expect(row?.public).toBeUndefined()
    })

    test(`${as}: cannot link a Slack account to its person or to a teammate`, async () => {
      for (const [path, slackUserId] of [
        ['/slack/user-mappings/self', 'U0SELF'],
        ['/slack/user-mappings', 'U0ADMIN'],
      ] as const) {
        expect(
          await request(as, 'PUT', path, {
            teamId: teamA,
            slackWorkspaceId: 'T0TEST',
            slackUserId,
          }),
        ).toMatchObject(REFUSED)
        expect(await getSlackUserMapping('T0TEST', teamA, slackUserId)).toBeNull()
      }
    })

    test(`${as}: cannot unlink a Slack account`, async () => {
      await upsertSlackUserMapping({
        slackWorkspaceId: 'T0TEST',
        slackUserId: 'U0KEPT',
        teamId: teamA,
        nuphosUserId: owner,
        createdBy: owner,
        enabled: true,
      })
      expect(
        await request(as, 'DELETE', `/slack/user-mappings/T0TEST/U0KEPT${query}`),
      ).toMatchObject(REFUSED)
      expect(await getSlackUserMapping('T0TEST', teamA, 'U0KEPT')).not.toBeNull()
    })

    test(`${as}: cannot start any other link of a chat account`, async () => {
      for (const path of LINK_STARTS)
        expect([path, await request(as, 'POST', path, { teamId: teamA })]).toMatchObject([
          path,
          REFUSED,
        ])
    })

    test(`${as}: cannot bring a Bot into a Slack channel`, async () => {
      for (const prefix of ['', `/teams/${teamA}`])
        expect(
          await request(as, 'POST', `${prefix}/slack/mappings/T0TEST/C0TEST/bots`, {
            teamId: teamA,
            botSessionId: bot,
          }),
        ).toMatchObject(REFUSED)
    })

    test(`${as}: still reads who is in the conversation`, async () => {
      expect((await call(as, 'GET', `/conversations/${task}/participants${query}`)).status).toBe(
        200,
      )
    })
  }

  for (const as of ['person', 'personal'] as const) {
    test(`${as}: invites with the computer, opens, closes and removes as before`, async () => {
      const at = `/conversations/${task}`

      expect(
        await call(as, 'POST', `${at}/participants${query}`, {
          userIds: [mate],
          grantComputerUse: false,
        }),
      ).toMatchObject({ status: 409, code: 'computer_use_required' })
      expect(
        (
          await call(as, 'POST', `${at}/participants${query}`, {
            userIds: [mate],
            grantComputerUse: true,
          })
        ).status,
      ).toBe(200)
      expect(await grantees(home)).toEqual([mate])
      for (const generalAccess of ['view', 'none']) {
        expect((await call(as, 'PATCH', `${at}/access${query}`, { generalAccess })).status).toBe(
          200,
        )
        expect((await stored(task))?.generalAccess).toBe(generalAccess as never)
      }
      expect((await call(as, 'DELETE', `${at}/participants/${mate}${query}`)).status).toBe(200)
      expect((await stored(task))?.participantIds).toEqual([])
      expect(
        (await call(as, 'POST', `/conversations/${chat}/agents${query}`, { sessionId: bot }))
          .status,
      ).toBe(200)
      expect(
        (await call(as, 'PATCH', `/conversations/${bot}/visibility${query}`, { public: true }))
          .status,
      ).toBe(200)
    })

    test(`${as}: links their own Slack account and reaches the other links as before`, async () => {
      const mine = { teamId: teamA, slackWorkspaceId: 'T0TEST', slackUserId: 'U0MINE' }

      expect((await request(as, 'PUT', '/slack/user-mappings/self', mine)).status).toBe(200)
      expect((await getSlackUserMapping('T0TEST', teamA, 'U0MINE'))?.nuphosUserId).toBe(owner)
      for (const path of LINK_STARTS)
        expect((await request(as, 'POST', path, { teamId: teamA })).code).not.toBe(
          'cli_token_forbidden',
        )
      expect(
        (await request(as, 'DELETE', `/slack/user-mappings/T0TEST/U0MINE${query}`)).status,
      ).toBe(200)
    })

    test(`${as}: creates a public Bot`, async () => {
      const made = await call(as, 'POST', '/bots', { teamId: teamA, title: 'Open', public: true })
      const row = await agentConversations().findOneAndDelete({ userId: owner, title: 'Open' })

      expect(made.status).toBe(201)
      expect(row?.public).toBe(true)
    })

    test(`${as}: moves the conversation and gives use of the other computer`, async () => {
      await agentConversations().updateOne(
        { sessionId: task },
        { $set: { participantIds: [mate] } },
      )
      expect((await move(as, true)).status).toBe(200)
      expect(await grantees(work)).toEqual([mate])
    })
  }

  test('revoking the key leaves what the person shared, and the key opened nothing', async () => {
    const path = `/conversations/${task}/participants${query}`
    const invite = { userIds: [mate], grantComputerUse: true }

    expect(await call('agent', 'POST', path, invite)).toMatchObject(REFUSED)
    expect(await grantees(home)).toEqual([])
    expect((await call('person', 'POST', path, invite)).status).toBe(200)
    expect(await revokeCliToken(owner, agentTokenId)).toBe(true)
    expect(await grantees(home)).toEqual([mate])
    expect((await call('agent', 'GET', path)).status).toBe(401)
  })

  test('an agent key that names no team reaches only its own team’s reminders', async () => {
    const listed = await call('agent', 'GET', '/reminders')

    expect(listed.json?.reminders?.map((r) => r.id)).toEqual([reminderA])
    for (const suffix of ['', query]) {
      expect((await call('agent', 'GET', `/reminders/${reminderB}${suffix}`)).status).toBe(404)
      expect((await call('agent', 'DELETE', `/reminders/${reminderB}${suffix}`)).status).toBe(404)
    }
    expect((await reminders().findOne({ _id: new ObjectId(reminderB) }))?.status).toBe('pending')
    expect((await call('agent', 'DELETE', `/reminders/${reminderA}`)).status).toBe(200)
  })

  test('an agent key neither plants a reminder in another team nor reads one by its key', async () => {
    const make = (sessionId: string, dedupeKey: string) =>
      call('agent', 'POST', '/reminders', {
        sessionId,
        text: 'planted',
        dueAt: new Date(Date.now() + 3_600_000).toISOString(),
        dedupeKey,
      })

    expect((await make(taskB, 'new')).status).toBe(404)
    expect(await make(task, 'daily')).toMatchObject({ status: 409, code: 'dedupe_key_in_use' })
    expect((await make(task, 'mine')).status).toBe(201)
  })

  test('the person still sees and cancels reminders in every team', async () => {
    const listed = await call('person', 'GET', '/reminders')

    expect(new Set(listed.json?.reminders?.map((r) => r.id))).toEqual(
      new Set([reminderA, reminderB]),
    )
    expect((await call('person', 'DELETE', `/reminders/${reminderB}`)).status).toBe(200)
  })
})
