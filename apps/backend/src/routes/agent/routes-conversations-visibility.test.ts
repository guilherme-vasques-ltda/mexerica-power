// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import '@/routes/agent'

import { beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { agentConversations } from '@/lib/agent/db/shared'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useSessionExecutionState } from '@/lib/test/doubles/session-execution-state'
import { portabilityDb } from '@/lib/test/runtime-portability-db'
import { withPublicBotsOn } from '@/mexerica/public-bots-test-support'

import { agent } from './router'

import type * as dbActual from '@/lib/db'

// These origin tests exercise public-Bot steering; ours stay off by default.
withPublicBotsOn()

const teamId = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const owner = 'bbbbbbbbbbbbbbbbbbbbbbbb'

let role = 'MEMBER'
let memory = portabilityDb()

useDb({ db: (() => memory) as unknown as typeof dbActual.db })
useIdentity({
  authenticateToken: async () => ({ user: { id: owner } }),
  getTeamMembership: async () => ({ role }),
})

// What was steered into the Bot's running turn.
let steers: { sessionId: string; text: string }[] = []

useAgentRunStore({
  getActiveAgentRunForSession: async (userId) => ({
    streamId: 's',
    startedAt: null,
    actorUserId: userId,
    runtimeOwned: false,
  }),
})
useSessionExecutionState({
  steerConversationRuntime: async (conversation, steer) => {
    steers.push({ sessionId: conversation.sessionId, text: steer.text })

    return steer.text
  },
})

async function seed(sessionId: string, extra: Record<string, unknown> = {}) {
  await agentConversations().insertOne({
    _id: sessionId as never,
    sessionId,
    userId: owner,
    teamId,
    title: sessionId,
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    ...extra,
  })
}

const app = new Hono().route('/agent', agent)

app.onError((error, c) =>
  c.json({ error: error.message }, (error as { status?: 403 | 404 }).status ?? 500),
)
const setPublic = (value: boolean) => patch({ public: value })
const patch = (body: object) =>
  app.request(`/agent/conversations/bot/visibility?teamId=${teamId}`, {
    method: 'PATCH',
    headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

beforeEach(async () => {
  role = 'MEMBER'
  memory = portabilityDb()
  steers = []
  await seed('bot', { avatar: '07-ada' })
})

test('made private, a running Bot is told which chats it left', async () => {
  const chat = { kind: 'channel', agentSessionIds: ['bot'], guestAgentIds: ['bot'] }

  expect((await setPublic(true)).status).toBe(200)
  await seed('mate-group', { ...chat, userId: 'mate', group: true })
  await seed('own-group', { ...chat, group: true })
  expect((await setPublic(false)).status).toBe(200)

  expect(steers).toEqual([
    {
      sessionId: 'bot',
      text: 'You were removed from a Nuphos channel (channelId mate-group). You can no longer read or post there.',
    },
  ])
})

test('made public, nothing is steered', async () => {
  expect((await setPublic(true)).status).toBe(200)
  expect(steers).toEqual([])
})

test('a team administrator lets teammates use the team’s MCP servers of their Bot, and stops it', async () => {
  const stored = async () =>
    (await agentConversations().findOne({ sessionId: 'bot' }))?.teammatesMcp ?? false

  expect((await patch({ teammatesMcp: true })).status).toBe(403)
  expect(await stored()).toBe(false)
  role = 'ADMINISTRATOR'
  expect((await patch({ teammatesMcp: true })).status).toBe(200)
  expect(await stored()).toBe(true)
  // Taking it back never depends on the role.
  role = 'EDITOR'
  expect((await patch({ teammatesMcp: false })).status).toBe(200)
  expect(await stored()).toBe(false)
})

test('that is said for a Bot of one’s own only, and by itself', async () => {
  role = 'ADMINISTRATOR'
  await agentConversations().updateOne({ sessionId: 'bot' }, { $set: { userId: 'mate' } })
  expect((await patch({ teammatesMcp: true })).status).toBe(404)
  expect((await patch({ teammatesMcp: true, public: true })).status).not.toBe(200)
  expect((await patch({ teammatesMcp: 'yes' })).status).not.toBe(200)
})
