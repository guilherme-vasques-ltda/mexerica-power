import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { mintPreviewMcpToken, verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { revokeToken } from '@/lib/internal-token/revocation'

import { turnCaller } from './ai-gateway-routes'

const POWER_TEAM = new ObjectId()
const FREE_TEAM = new ObjectId()
const OWNER = new ObjectId().toHexString()
const ALICE = new ObjectId().toHexString()
const BOB = new ObjectId().toHexString()
const STRANGER = new ObjectId().toHexString()
const SHARED = `mexerica-ai-shared-${POWER_TEAM.toHexString()}`
const BOT = `mexerica-ai-bot-${POWER_TEAM.toHexString()}`

const turn = (args: { sender: string; sessionId: string; human?: boolean; teamId?: ObjectId }) =>
  mintPreviewMcpToken({
    userId: args.sender,
    conversationOwnerUserId: OWNER,
    sessionId: args.sessionId,
    teamId: (args.teamId ?? POWER_TEAM).toHexString(),
    apiOrigin: 'http://backend.test',
    humanTurn: args.human,
  })
const callerOf = async (token: string) => turnCaller(`Bearer ${token}`)
const refused = async (token: string) => {
  const error = await callerOf(token).then(
    () => null,
    (caught: unknown) => caught as { status?: number },
  )

  return error?.status
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('IA do Mexerica turn identity on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    const now = new Date()
    const member = (userId: string) => ({
      userId: new ObjectId(userId),
      role: 'EDITOR',
      joinedAt: now,
    })

    await teams().insertMany([
      {
        _id: POWER_TEAM,
        name: 'Power team',
        avatarUrl: '',
        ownerID: new ObjectId(OWNER),
        contactEmails: [],
        members: [OWNER, ALICE, BOB].map(member),
        billing: { plan: 'power' },
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: FREE_TEAM,
        name: 'Free team',
        avatarUrl: '',
        ownerID: new ObjectId(ALICE),
        contactEmails: [],
        members: [ALICE, OWNER].map(member),
        createdAt: now,
        updatedAt: now,
      },
    ] as never)
    const conversation = {
      teamId: POWER_TEAM.toHexString(),
      userId: OWNER,
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
    }

    await agentConversations().insertMany([
      { ...conversation, sessionId: SHARED, title: 'Shared', participantIds: [ALICE] },
      { ...conversation, sessionId: BOT, title: 'Acme Bot', avatar: '07-ada' },
    ] as never)
  })

  afterAll(async () => {
    await agentConversations().deleteMany({ sessionId: { $in: [SHARED, BOT] } })
    await teams().deleteMany({ _id: { $in: [POWER_TEAM, FREE_TEAM] } })
    await closeDb()
  })

  test('a person who sends the turn pays, in the conversation’s team and plan', async () => {
    expect(await callerOf(await turn({ sender: ALICE, sessionId: SHARED, human: true }))).toEqual({
      userId: ALICE,
      teamId: POWER_TEAM.toHexString(),
      plan: 'power',
    })
  })

  test('a turn nobody sent counts for the conversation’s owner', async () => {
    for (const sender of [OWNER, ALICE]) {
      expect(await callerOf(await turn({ sender, sessionId: SHARED }))).toMatchObject({
        userId: OWNER,
        teamId: POWER_TEAM.toHexString(),
      })
    }
  })

  test('a Bot called by someone in a group counts for the Bot’s owner', async () => {
    expect(await callerOf(await turn({ sender: BOB, sessionId: BOT, human: true }))).toEqual({
      userId: OWNER,
      teamId: POWER_TEAM.toHexString(),
      plan: 'power',
    })
  })

  test('refuses a token for another team, a stranger, a revoked turn or no turn at all', async () => {
    expect(
      await refused(
        await turn({ sender: ALICE, sessionId: SHARED, human: true, teamId: FREE_TEAM }),
      ),
    ).toBe(403)
    expect(await refused(await turn({ sender: STRANGER, sessionId: SHARED, human: true }))).toBe(
      403,
    )
    expect(await refused(await turn({ sender: BOB, sessionId: SHARED, human: true }))).toBe(403)
    expect(await refused('app-session-token')).toBe(403)
    const revoked = await turn({ sender: ALICE, sessionId: SHARED, human: true })
    const claims = verifyPreviewMcpToken(revoked)

    await revokeToken(claims?.jti ?? '', claims?.exp ?? 0, 'test')
    expect(await refused(revoked)).toBe(401)
  })
})
