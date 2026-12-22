// A Bot's turn brings its person's Bot into a Slack channel, or makes one public, only on that
// person's word, as channel_invite does. Real MongoDB, the token a turn is handed and the real team
// routes; the run store and the Slack installation are doubles. Runs when TEST_MONGODB_URI is set.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { agentDevices } from '@/lib/agent/devices/store'
import { createSessionTools } from '@/lib/agent/tools-sessions'
import { previewSessionAccess } from '@/lib/claude-code-preview/credentials-mcp'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { slackChannelMappings, upsertSlackChannelMapping } from '@/lib/slack/agent-bot'
import { ensureExternalChat } from '@/lib/slack/external-chats'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useSlackInstallations } from '@/lib/test/doubles/slack-installations'
import { teamsRoutes } from '@/routes/teams'

const id = () => new ObjectId().toHexString()
const owner = id()
const mate = id()
const teamId = id()
const people = [owner, mate]
const bot = crypto.randomUUID()
const mine = crypto.randomUUID()
const mates = crypto.randomUUID()
const channel = `C${id().toUpperCase()}`
const now = new Date()
const tokens = { turn: '', person: '' }
// The chats the running turn answers; null when the store cannot say.
let answering: string[] | null = []
let record = ''

useAgentRunStore({
  getActiveAgentRunForSession: async () =>
    answering ? { streamId: 's', startedAt: null, actorUserId: null, runtimeOwned: false } : null,
  knownRunChannels: async () => answering,
})
useSlackInstallations({ resolveInstalledWorkspaceBot: async () => null })

const app = new Hono().route('/teams', teamsRoutes).onError(errorHandler)

async function bring(as: keyof typeof tokens) {
  const response = await app.request(`/teams/${teamId}/slack/mappings/T1/${channel}/bots`, {
    method: 'POST',
    headers: { authorization: `Bearer ${tokens[as]}`, 'content-type': 'application/json' },
    body: JSON.stringify({ botSessionId: bot }),
  })
  const json = (await response.json()) as { error?: { code?: string } }

  return { status: response.status, code: json.error?.code }
}

const inChannel = async () =>
  (await agentConversations().findOne({ sessionId: record }))?.agentSessionIds ?? []

async function create(open: boolean) {
  const tool = createSessionTools(owner, bot, teamId).create_bot as unknown as {
    execute: (input: object, options: object) => Promise<{ session_id?: string; error?: string }>
  }
  const made = await tool.execute({ label: 'x', name: 'Made', public: open }, {})
  const row = await agentConversations().findOne({ teamId, title: 'Made' })

  return { error: made.error, made: Boolean(row), public: row?.public ?? false }
}

/** The turn's chats, whether the owner's word is there, and why. */
const CASES: [string, () => string[] | null, boolean][] = [
  ['their own chat with the Bot', () => [], true],
  ['a chat the owner is in', () => [mine], true],
  ['a chat the owner is not in', () => [mates], false],
  ['nobody can say which chat, and a teammate has the Bot in one', () => null, false],
]

describe.skipIf(!process.env.TEST_MONGODB_URI)('opening a Bot to others from a turn', () => {
  const publicBots = config.mexericaPublicBots.enabled

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    config.mexericaPublicBots.enabled = true
    await connectDb()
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
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Test',
      avatarUrl: '',
      ownerID: new ObjectId(owner),
      contactEmails: [],
      createdAt: now,
      updatedAt: now,
      members: people.map((userId) => ({
        userId: new ObjectId(userId),
        role: 'EDITOR' as const,
        joinedAt: now,
      })),
    })
    // A new Bot starts on a computer with an agent signed in.
    await agentDevices().insertOne({
      userId: owner,
      deviceId: 'computer',
      label: 'computer',
      platform: 'darwin',
      allowLocalExec: true,
      createdAt: now,
      updatedAt: now,
    })
    await runtimePresenceStore().put(owner, 'computer', {
      conn: 'computer',
      seenAt: Date.now(),
      status: { agents: { 'claude-code': { cli: { installed: true, loggedIn: true } } } } as never,
    })
    tokens.person = await createUserSession(owner)
  })

  beforeEach(async () => {
    answering = []
    const row = {
      userId: owner,
      teamId,
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
    }
    const chat = { ...row, kind: 'channel', group: true, agentSessionIds: [bot] }

    await agentConversations().insertMany([
      { ...row, sessionId: bot, title: 'Bot', avatar: '07-ada', public: true },
      { ...chat, sessionId: mine, title: 'mine', participantIds: [mate] },
      { ...chat, sessionId: mates, title: 'mates', userId: mate, guestAgentIds: [bot] },
    ] as never)
    const mapping = await upsertSlackChannelMapping({
      slackWorkspaceId: 'T1',
      slackChannelId: channel,
      teamId,
      createdBy: mate,
      enabled: true,
    })

    record = (await ensureExternalChat(mapping, mate, channel))!
    const access = await previewSessionAccess(bot, teamId, owner, owner, {
      backendUrl: 'http://backend.test',
      includeCustomMcp: false,
    })

    tokens.turn = access.runtimeEnv?.NUPHOS_TOKEN ?? ''
    expect(tokens.turn).not.toBe('')
  })

  afterEach(async () => {
    await agentConversations().deleteMany({ teamId })
    await slackChannelMappings().deleteMany({ teamId })
  })

  afterAll(async () => {
    config.mexericaPublicBots.enabled = publicBots
    await agentDevices().deleteMany({ userId: owner })
    await userSessions().deleteMany({ userId: owner })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await users().deleteMany({ _id: { $in: people.map((userId) => new ObjectId(userId)) } })
    await closeDb()
  })

  for (const [where, chats, allowed] of CASES) {
    test(`Slack channel, ${where}: ${allowed ? 'brings the Bot' : 'refused'}`, async () => {
      answering = chats()
      expect(await bring('turn')).toEqual(
        allowed ? { status: 200, code: undefined } : { status: 403, code: 'owners_word_required' },
      )
      expect(await inChannel()).toEqual(allowed ? [bot] : [])
    })

    test(`public Bot, ${where}: ${allowed ? 'made' : 'refused'}`, async () => {
      answering = chats()
      const result = await create(true)

      expect(result).toMatchObject({ made: allowed, public: allowed })
      if (allowed) expect(result.error).toBeUndefined()
      else expect(result.error).toContain('your owner is not in')
    })
  }

  test('a private Bot is still made from any chat', async () => {
    answering = [mates]
    expect(await create(false)).toEqual({ error: undefined, made: true, public: false })
  })

  test('the person brings their Bot into the channel whatever its turn answers', async () => {
    answering = [mates]
    expect((await bring('person')).status).toBe(200)
    expect(await inChannel()).toEqual([bot])
  })
})
