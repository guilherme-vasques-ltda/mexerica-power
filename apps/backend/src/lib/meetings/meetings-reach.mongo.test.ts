// Which meetings a Bot reads and leaves, over the real `/mcp-tools` endpoint with the token its run
// is started with, and what is stored (MEP-1974). Fictitious data in an isolated database.
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { closeDb, connectDb } from '@/lib/db'
import { useAgentsIdentity } from '@/lib/test/doubles/agents-identity'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { BERGA_SOURCE } from '@/mexerica/berga/marker'
import { agentSessions } from '@/routes/agent-sessions'

import * as recall from './recall'
import { appendMeetingSegment, meetingTranscripts } from './transcript-store'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const ana = new ObjectId().toHexString()
const team = new ObjectId().toHexString()
const realRecall = config.meetings.recall
const left = spyOn(recall, 'leaveMeeting')

// Only the identity checks are stood in for: they call the account service, not this backend.
useTokenRevocation({ isTokenRevoked: async () => false, inheritRevocation: async () => false })
useAgentsIdentity({
  verifyAgentForActor: async (userId, owner, sessionId) => ({
    userId,
    sessionId,
    conversationOwnerUserId: owner,
  }),
})
useIdentity({ getTeamMembership: async () => ({ role: 'EDITOR', team: { id: team } }) })

async function conversation(over: Record<string, unknown>) {
  const sessionId = crypto.randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId: ana,
    teamId: team,
    title: 'Conversa',
    firstMessage: '',
    messageCount: 1,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    generalAccess: 'none',
    agentRuntime: 'claude-code',
    ...over,
  } as never)

  return sessionId
}

/** A Bot and the job in a call it started, where one thing was said. */
async function botInCall(bot: Record<string, unknown> = {}, job: Record<string, unknown> = {}) {
  const parent = await conversation({ avatar: '05-rembrandt', ...bot })
  const botId = crypto.randomUUID()
  const call = await conversation({
    parentSessionId: parent,
    meeting: { botId, url: 'https://meet.example.invalid/sala' },
    ...(bot.projectBotOf ? { projectBotId: parent } : {}),
    ...job,
  })

  await appendMeetingSegment({
    deliveryId: crypto.randomUUID(),
    botId,
    sessionId: call,
    teamId: team,
    userId: ana,
    botName: 'Ada',
    kind: 'speech',
    speaker: 'Ana',
    text: `dito em ${botId}`,
    recallTimestampMs: 1,
  })

  return { bot: parent, call, botId }
}

async function ask(from: string, name: string, threadId?: string) {
  const token = await mintPreviewMcpToken({
    userId: ana,
    sessionId: from,
    teamId: team,
    apiOrigin: 'https://backend.test',
  })
  const response = await agentSessions.request(`/${from}/teams/${team}/mcp-tools`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: { label: 'Reunião', ...(threadId ? { threadId } : {}) } },
    }),
  })

  expect(response.status).toBe(200)

  return JSON.stringify(await response.json())
}

type InCall = Awaited<ReturnType<typeof botInCall>>

describe.skipIf(!mongoEnabled)('the meetings a Bot reads and leaves (MEP-1974)', () => {
  let own: InCall
  let other: InCall
  let reserved: InCall
  let ordinary: InCall
  let another: InCall

  /** Reads and leaves, or is told the same as for a conversation with no meeting. */
  async function expectReach(from: string, target: InCall, reaches: boolean) {
    left.mockClear()
    const read = await ask(from, 'meeting_transcript_read', target.call)
    const leave = await ask(from, 'meeting_leave', target.call)

    expect(read.includes(`dito em ${target.botId}`)).toBe(reaches)
    expect(read.includes('That conversation is not a meeting.')).toBe(!reaches)
    expect(leave.includes('That conversation is not in a meeting.')).toBe(!reaches)
    expect(left.mock.calls.map(([botId]) => botId)).toEqual(reaches ? [target.botId] : [])
  }

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    await connectDb()
    config.meetings.recall = {
      ...realRecall,
      apiKey: 'fictitious',
      region: 'us-west-2',
      allowedTeams: [team],
    } as never
    const ofProject = (id: string) =>
      [{ projectBotOf: id, mexericaProjectId: id }, { mexericaProjectId: id }] as const

    own = await botInCall(...ofProject(crypto.randomUUID()))
    other = await botInCall(...ofProject(crypto.randomUUID()))
    reserved = await botInCall({ reservedFromBots: true })
    ordinary = await botInCall()
    another = await botInCall()
  }, 60_000)

  beforeEach(() => {
    left.mockReset().mockResolvedValue(undefined as never)
  })

  afterAll(async () => {
    config.meetings.recall = realRecall
    left.mockRestore()
    await agentConversations().deleteMany({ teamId: team })
    await meetingTranscripts().deleteMany({ teamId: team })
    await closeDb()
  })

  test('each Bot reaches the call it started, and the call’s own job does too', async () => {
    // A reserved Bot is given no meeting tool at all, so it is only a target here.
    for (const one of [own, other, ordinary]) {
      await expectReach(one.bot, one, true)
      expect(await ask(one.call, 'meeting_transcript_read')).toContain(`dito em ${one.botId}`)
    }
  })

  test('a project’s Bot, and its job, reach no call outside the project', async () => {
    for (const from of [own.bot, own.call])
      for (const outside of [other, reserved, ordinary]) await expectReach(from, outside, false)
  })

  test('an ordinary Bot reaches another ordinary one’s call, never a reserved one’s', async () => {
    await expectReach(ordinary.bot, another, true)
    await expectReach(ordinary.bot, reserved, false)
  })

  test('Berga reads the call of a project’s job and does not leave it', async () => {
    const berga = await conversation({ metadata: { source: BERGA_SOURCE } })

    left.mockClear()
    expect(await ask(berga, 'meeting_transcript_read', own.call)).toContain(`dito em ${own.botId}`)
    expect(await ask(berga, 'meeting_leave', own.call)).toContain(
      'That conversation is not in a meeting.',
    )
    expect(left).not.toHaveBeenCalled()
  })
})
