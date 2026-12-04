import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { mintPreviewMcpToken, verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { revokeToken } from '@/lib/internal-token/revocation'

import {
  MEXERICA_AI_TOKEN_ENV,
  mintMexericaAiTurnToken,
  turnCaller,
  verifyMexericaAiTurnToken,
  withMexericaAiTurn,
} from './ai-gateway-turn'

const POWER_TEAM = new ObjectId()
const FREE_TEAM = new ObjectId()
const OWNER = new ObjectId().toHexString()
const ALICE = new ObjectId().toHexString()
const BOB = new ObjectId().toHexString()
const STRANGER = new ObjectId().toHexString()
const SHARED = `mexerica-ai-shared-${POWER_TEAM.toHexString()}`
const BOT = `mexerica-ai-bot-${POWER_TEAM.toHexString()}`
const IDLE = `mexerica-ai-idle-${POWER_TEAM.toHexString()}`

const turn = async (args: {
  sender: string
  sessionId: string
  human?: boolean
  teamId?: ObjectId
}) => {
  const token = await mintMexericaAiTurnToken({
    actorUserId: args.sender,
    ownerUserId: OWNER,
    sessionId: args.sessionId,
    teamId: (args.teamId ?? POWER_TEAM).toHexString(),
    humanTurn: args.human,
  })

  if (!token) throw new Error('no active turn')

  return token
}
const setTurn = (sessionId: string, key: string | null) =>
  agentConversations().updateOne(
    { sessionId },
    key
      ? { $set: { 'claudeCodePreviewContext.activeTurnKey': key } }
      : { $unset: { 'claudeCodePreviewContext.activeTurnKey': '' } },
  )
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
      claudeCodePreviewContext: { activeTurnKey: 'turn-1' },
    }

    await agentConversations().insertMany([
      { ...conversation, sessionId: SHARED, title: 'Shared', participantIds: [ALICE] },
      { ...conversation, sessionId: BOT, title: 'Acme Bot', avatar: '07-ada' },
      { ...conversation, sessionId: IDLE, title: 'Idle', claudeCodePreviewContext: {} },
    ] as never)
  })

  afterAll(async () => {
    await agentConversations().deleteMany({ sessionId: { $in: [SHARED, BOT, IDLE] } })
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

  test('a Bot called by anyone in its team counts for the Bot’s owner', async () => {
    for (const sender of [OWNER, BOB]) {
      expect(await callerOf(await turn({ sender, sessionId: BOT, human: true }))).toEqual({
        userId: OWNER,
        teamId: POWER_TEAM.toHexString(),
        plan: 'power',
      })
    }
  })

  test('an actor outside the Bot’s team is refused, even though its owner would pay', async () => {
    expect(await refused(await turn({ sender: STRANGER, sessionId: BOT, human: true }))).toBe(403)
    const token = await turn({ sender: BOB, sessionId: BOT, human: true })
    const bob = { userId: new ObjectId(BOB) }

    await teams().updateOne({ _id: POWER_TEAM }, { $pull: { members: bob } } as never)
    try {
      expect(await refused(token)).toBe(403)
    } finally {
      await teams().updateOne({ _id: POWER_TEAM }, {
        $push: { members: { ...bob, role: 'EDITOR', joinedAt: new Date() } },
      } as never)
    }
  })

  test('the conversation token alone cannot spend, and the turn token works nowhere else', async () => {
    const conversationToken = await mintPreviewMcpToken({
      userId: ALICE,
      conversationOwnerUserId: OWNER,
      sessionId: SHARED,
      teamId: POWER_TEAM.toHexString(),
      apiOrigin: 'http://backend.test',
      humanTurn: true,
    })
    const turnToken = await turn({ sender: ALICE, sessionId: SHARED, human: true })

    expect(await refused(conversationToken)).toBe(403)
    expect(verifyPreviewMcpToken(turnToken)).toBeNull()
    expect(verifyMexericaAiTurnToken(turnToken)).toMatchObject({ sid: SHARED, trn: 'turn-1' })
  })

  test('a turn token stops working when its turn ends or another begins', async () => {
    const token = await turn({ sender: ALICE, sessionId: SHARED, human: true })

    try {
      await setTurn(SHARED, null)
      expect(await refused(token)).toBe(403)
      await setTurn(SHARED, 'turn-2')
      expect(await refused(token)).toBe(403)
      expect(await callerOf(await turn({ sender: ALICE, sessionId: SHARED, human: true }))).toEqual(
        expect.objectContaining({ userId: ALICE }),
      )
    } finally {
      await setTurn(SHARED, 'turn-1')
    }
  })

  test('no token is minted without an active turn, nor with the feature off', async () => {
    const ref = {
      actorUserId: OWNER,
      ownerUserId: OWNER,
      sessionId: IDLE,
      teamId: POWER_TEAM.toHexString(),
    }

    expect(await mintMexericaAiTurnToken(ref)).toBeNull()
    expect(await withMexericaAiTurn({ runtimeEnv: { A: '1' } }, ref, true)).toEqual({
      runtimeEnv: { A: '1' },
    })
    const shared = { ...ref, actorUserId: ALICE, sessionId: SHARED, humanTurn: true }

    expect(await withMexericaAiTurn({ runtimeEnv: { A: '1' } }, shared, false)).toEqual({
      runtimeEnv: { A: '1' },
    })
    const on = await withMexericaAiTurn<{ runtimeEnv: Record<string, string> }>(
      { runtimeEnv: { A: '1' } },
      shared,
      true,
    )

    expect(await callerOf(on.runtimeEnv[MEXERICA_AI_TOKEN_ENV] ?? '')).toMatchObject({
      userId: ALICE,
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
    const claims = verifyMexericaAiTurnToken(revoked)

    await revokeToken(claims?.jti ?? '', claims?.exp ?? 0, 'test')
    expect(await refused(revoked)).toBe(401)
  })
})
