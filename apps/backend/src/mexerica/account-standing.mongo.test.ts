// A blocked account against a real MongoDB, with made-up people: every way it could still act is
// refused, other people are spared, and lifting the block finds every link and Trigger as it was.
import { randomBytes } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { agentRuns } from '@/lib/agent/run-admission'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { resolveExecutionAuthorization } from '@/lib/agent/trigger-executor-authorization'
import { endJob } from '@/lib/agent/trigger-scheduler'
import { mintPreviewMcpToken, verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { dashboardPanelAgent } from '@/lib/dashboards/panel-principal'
import { closeDb, connectDb, db } from '@/lib/db'
import { discordAgentThreads, discordUserMappings } from '@/lib/discord/store'
import { AppError, errorHandler } from '@/lib/errors'
import { isTokenRevoked } from '@/lib/internal-token/revocation'
import * as larkApi from '@/lib/lark/api'
import { larkUserMappings } from '@/lib/lark/agent-bot-store'
import { slackUserMappings } from '@/lib/slack/agent-bot/collections'
import { resolveSlackUserMapping } from '@/lib/slack/user-mapping'
import { whatsappAgents } from '@/lib/whatsapp/store'
import { handleWhatsAppMessage } from '@/lib/whatsapp/turn'
import { dashboardPanels } from '@/models'
import { launchQueuedChatTurn } from '@/routes/agent/session-queue-turn'
import { runAgentForTrigger } from '@/routes/agent/trigger-run'
import { handleDiscordModeCommand } from '@/routes/discord/mode-command'
import { processDiscordInteraction } from '@/routes/discord/interactions'
import { resolveLarkUser } from '@/routes/lark/turn'
import { requireUserOrConversationAuth } from '@/routes/teams/conversation-auth'

import { blockAccount, unblockAccount } from './account-block'
import { stopTurnsOf } from './account-turns'
import { countingTriggerFailures } from './trigger-auto-pause'

import type { ConversationTeamAuthVariables } from '@/routes/teams/conversation-auth'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const [ana, bruno, team] = [new ObjectId(), new ObjectId(), new ObjectId()]
const [anaId, brunoId, teamId] = [ana, bruno, team].map((id) => id.toHexString()) as [
  string,
  string,
  string,
]
const session = (name: string) => `${name}-${tag}`
const users = () => db().collection<Record<string, unknown>>('users')
const teams = () => db().collection<Record<string, unknown>>('teams')
const disabled = { code: 'account_disabled' }

async function clean() {
  await users().deleteMany({ _id: { $in: [ana, bruno] } })
  await teams().deleteMany({ _id: team })
  await agentConversations().deleteMany({ teamId })
  await agentTriggers().deleteMany({ teamId })
  await slackUserMappings().deleteMany({ teamId })
  await larkUserMappings().deleteMany({ teamId })
  await discordUserMappings().deleteMany({ teamId })
  await discordAgentThreads().deleteMany({ teamId })
  await whatsappAgents().deleteMany({ teamId })
  await dashboardPanels().deleteMany({ teamId: team })
}

describe.skipIf(!mongoEnabled)('a blocked account', () => {
  beforeAll(connectDb)
  beforeEach(async () => {
    await clean()
    const at = new Date('2026-01-01T00:00:00Z')

    await users().insertMany(
      [ana, bruno].map((_id, index) => ({
        _id,
        email: `p${index}.${tag}@example.test`,
        name: `P${index}`,
        username: `p${index}-${tag}`,
        avatarURL: '',
        language: 'pt-BR',
        createdAt: at,
        updatedAt: at,
      })),
    )
    await teams().insertOne({
      _id: team,
      name: 'Loja',
      createdAt: at,
      updatedAt: at,
      ownerID: bruno,
      members: [
        { userId: ana, role: 'EDITOR' },
        { userId: bruno, role: 'ADMINISTRATOR' },
      ],
    })
    await agentConversations().insertMany(
      [
        { sessionId: session('ana'), userId: anaId },
        { sessionId: session('bruno'), userId: brunoId },
      ].map((row) => ({ ...row, teamId, createdAt: at, lastActiveAt: at })) as never,
    )
  })
  afterEach(() => {
    agentRuns.clear()
  })
  afterAll(async () => {
    await clean()
    await closeDb()
  })

  const token = (userId: string, own = userId, name = own === anaId ? 'ana' : 'bruno') =>
    mintPreviewMcpToken({
      userId,
      conversationOwnerUserId: own,
      sessionId: session(name),
      teamId,
      apiOrigin: 'https://unit-test.invalid',
    })

  test('a conversation token already issued is refused, and does not come back', async () => {
    const app = new Hono<{ Variables: ConversationTeamAuthVariables }>()

    app.onError(errorHandler)
    app.get('/teams/:teamId/ping', requireUserOrConversationAuth, (c) => c.text('ok'))
    const ask = async (bearer: string) =>
      (
        await app.request(`/teams/${teamId}/ping`, {
          headers: { Authorization: `Bearer ${bearer}` },
        })
      ).status
    const [mine, theirs] = [await token(anaId), await token(brunoId)]

    expect(await ask(mine)).toBe(200)
    await blockAccount(anaId)
    expect(await ask(mine)).toBe(401)
    expect(await ask(theirs)).toBe(200)
    // A turn of someone else's in the blocked person's own conversation, too.
    expect(await isTokenRevoked(verifyPreviewMcpToken(await token(brunoId, anaId))!)).toBe(true)
    const old = verifyPreviewMcpToken(mine)!

    await unblockAccount(anaId, new Date(Date.now() + 2000))
    expect(await isTokenRevoked(old)).toBe(true)
    expect(await isTokenRevoked({ ...old, iat: old.iat + 5 })).toBe(false)
  })

  test('a dashboard script of theirs gets no credential', async () => {
    const _id = new ObjectId()
    const iat = Math.floor(Date.now() / 1000)
    const claims = (sub: string) => ({ sub, tid: teamId, pid: _id.toHexString(), iat }) as never

    await dashboardPanels().insertOne({ _id, teamId: team } as never)
    expect(await dashboardPanelAgent(claims(anaId))).not.toBeNull()
    await blockAccount(anaId)
    expect(await dashboardPanelAgent(claims(anaId))).toBeNull()
    expect(await dashboardPanelAgent(claims(brunoId))).not.toBeNull()
  })

  test('no turn starts as them, in their conversation, or from what they left queued', async () => {
    await blockAccount(anaId)
    const turn = (userId: string, conversationOwnerUserId: string, name: string) =>
      runAgentForTrigger({
        userId,
        conversationOwnerUserId,
        teamId,
        sessionId: session(name),
        messages: [],
        firstMessage: '',
        nuphosToken: '',
      })

    await expect(turn(anaId, anaId, 'ana')).rejects.toMatchObject(disabled)
    await expect(turn(brunoId, anaId, 'ana')).rejects.toMatchObject(disabled)
    await expect(turn(anaId, brunoId, 'bruno')).rejects.toMatchObject(disabled)
    const conversation = (await agentConversations().findOne({ sessionId: session('bruno') }))!

    await expect(
      launchQueuedChatTurn(
        conversation,
        { id: 'm1', actorUserId: anaId, source: 'app', chat: {} } as never,
        () => undefined,
      ),
    ).rejects.toMatchObject(disabled)
  })

  test('what was running stops, and only that', async () => {
    const run = (name: string, owner: string, actor: string) => {
      const abortController = new AbortController()

      agentRuns.set(`${owner}:${name}`, {
        key: `${owner}:${name}`,
        streamId: name,
        sessionId: session(name),
        userId: owner,
        trace: { userId: actor },
        frames: [],
        done: false,
        abortController,
        createdAt: Date.now(),
      } as never)

      return abortController.signal
    }
    const own = run('ana', anaId, anaId)
    const elsewhere = run('bruno', brunoId, anaId)
    const theirs = run('other', brunoId, brunoId)

    expect(await stopTurnsOf(anaId)).toBe(2)
    expect([own.aborted, elsewhere.aborted, theirs.aborted]).toEqual([true, true, false])
    const again = run('ana', anaId, anaId)

    await blockAccount(anaId)
    for (let tries = 0; !again.aborted && tries < 100; tries++) await Bun.sleep(20)
    expect(again.aborted).toBe(true)
  })

  test('a scheduled Trigger is skipped, not paused nor counted, and runs again afterwards', async () => {
    const trigger = {
      _id: new ObjectId(),
      name: 'diário',
      userId: anaId,
      teamId,
      targetSessionId: session('ana'),
      enabled: true,
      triggerType: 'cron',
      executionAuthorizationStatus: 'valid',
    }

    await agentTriggers().insertOne(trigger as never)
    const before = await agentTriggers().findOne({ _id: trigger._id })
    const fire = () =>
      countingTriggerFailures(trigger._id.toHexString(), () =>
        resolveExecutionAuthorization(before!),
      )

    await blockAccount(anaId)
    for (let i = 0; i < 6; i++) await expect(fire()).rejects.toMatchObject(disabled)
    expect(await agentTriggers().findOne({ _id: trigger._id })).toEqual(before)
    expect(() => {
      endJob(new AppError(403, 'account_disabled', ''))
    }).not.toThrow()
    await unblockAccount(anaId)
    expect((await fire()).target.sessionId).toBe(session('ana'))
  })

  test('Slack, Lark and Discord links count as none while it lasts, and stay', async () => {
    const at = { enabled: true, createdBy: 'test', createdAt: new Date(), updatedAt: new Date() }

    await slackUserMappings().insertMany([
      { ...at, slackWorkspaceId: 'T1', slackUserId: 'UA', teamId, nuphosUserId: anaId },
      { ...at, slackWorkspaceId: 'T1', slackUserId: 'UB', teamId, nuphosUserId: brunoId },
    ])
    await larkUserMappings().insertOne({
      ...at,
      appId: 'app',
      larkOpenId: 'LA',
      teamId,
      nuphosUserId: anaId,
    })
    const profile = spyOn(larkApi, 'fetchLarkUser').mockResolvedValue({ name: 'Ana' } as never)
    const slack = async (user: string) =>
      (await resolveSlackUserMapping('T1', teamId, user, 'xoxb')).mapping?.nuphosUserId ?? null
    const lark = async () =>
      (await resolveLarkUser({ ctx: {} as never, appId: 'app', teamId, openId: 'LA' })).mapping

    expect([await slack('UA'), (await lark())?.nuphosUserId]).toEqual([anaId, anaId])
    await blockAccount(anaId)
    expect([await slack('UA'), await lark(), await slack('UB')]).toEqual([null, null, brunoId])
    await unblockAccount(anaId)
    expect([await slack('UA'), (await lark())?.nuphosUserId]).toEqual([anaId, anaId])
    profile.mockRestore()
  })

  test('a tool approval from Discord is not accepted', async () => {
    const claimed: string[] = []
    const press = () =>
      processDiscordInteraction(
        {
          type: 3,
          guild_id: 'g',
          channel_id: 'c',
          member: { user: { id: 'DA' } },
          data: { custom_id: 'nuphos:tool:approve:d1' },
        } as never,
        {
          discordDecisions: () => ({
            findOne: async () => ({ _id: 'd1', guildId: 'g', teamId, actorUserId: anaId }),
          }),
          discordUserMappings: () => ({ findOne: async () => ({ nuphosUserId: anaId }) }),
          getTeamMembership: async () => ({ role: 'EDITOR' }),
          findPreviewWaitByRef: async () => {
            claimed.push('looked')

            return null
          },
        } as never,
      )

    await press()
    expect(claimed).toHaveLength(1)
    await blockAccount(anaId)
    expect(JSON.stringify(await press())).toContain('Only the person')
    expect(claimed).toHaveLength(1)
    expect(typeof handleDiscordModeCommand).toBe('function')
  })

  test('WhatsApp stays silent and keeps its connection', async () => {
    const agent = {
      _id: new ObjectId(),
      teamId,
      userId: anaId,
      sessionId: session('ana'),
      token: 'sealed',
      createdAt: new Date(),
    }
    const admitted: string[] = []

    await whatsappAgents().insertOne(agent as never)
    const receive = () =>
      handleWhatsAppMessage({
        agent: agent as never,
        client: { sendText: async () => undefined } as never,
        message: { id: 'm1', from: 'x', text: 'oi' },
        signal: new AbortController().signal,
        runner: {
          admitChannelTurn: async () => {
            admitted.push('turn')

            return { mode: 'taken' }
          },
          runAgentForTrigger: async () => ({ status: 'completed' }),
        },
      })

    await blockAccount(anaId)
    await receive()
    expect(admitted).toEqual([])
    expect(await whatsappAgents().countDocuments({ _id: agent._id })).toBe(1)
    await unblockAccount(anaId)
    await receive()
    expect(admitted).toEqual(['turn'])
  })
})
