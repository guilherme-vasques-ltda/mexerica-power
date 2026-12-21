import { randomUUID } from 'node:crypto'

import { expect, setSystemTime, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import * as channelChat from '@/lib/agent/channel-chat'
import { agentConversations, agentMessages, getConversationWithMessages } from '@/lib/agent/db'
import { systemSender } from '@/lib/agent/message-metadata'
import { agentRuns } from '@/lib/agent/run-admission'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { closeDb, connectDb } from '@/lib/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { preparePreviewTurn } from '@/routes/agent/chat-preview-prepare'
import { serializeMessageDoc } from '@/routes/agent/errors'
import { createAgentRun } from '@/routes/agent/run-registry'
import { agentSessions } from '@/routes/agent-sessions'

import { publicSearchNoticeId } from './public-search-notice'
import { confirmPublicSearch, previewPublicSearch } from './public-search-preview'
import { ENGINE } from './report'

import type { AgentConversation } from '@/lib/agent/db'

const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const otherUserId = new ObjectId().toHexString()
const otherTeamId = new ObjectId().toHexString()
const connection = `engine-${randomUUID()}`
const runtime = `local_${userId}_device_${ENGINE}_${connection}`
const revision = randomUUID()
const model = 'claude-haiku-4-5-20251001'
const quotedAt = new Date('2026-12-20T12:00:00Z')

useIdentity({
  getTeamMembership: async (actor, team) =>
    [userId, otherUserId].includes(actor) && [teamId, otherTeamId].includes(team)
      ? { role: 'EDITOR', team: { id: team } }
      : null,
})
useRedis({ redisEnabled: () => false, withRedis: async () => null })
useTokenRevocation({ isTokenRevoked: async () => false })
useRuntimeCatalog({
  requireRuntimeInstance: async () => ({
    id: runtime,
    provider: ENGINE,
    kind: 'local',
    label: 'Fixture',
    status: 'active',
    createdAt: quotedAt.toISOString(),
    local: {
      ownerUserId: userId,
      deviceId: 'device',
      deviceLabel: 'Fixture',
      instanceId: connection,
      online: true,
      signedIn: true,
      engine: {
        origin: 'embedded',
        kind: 'card',
        version: '1',
        model,
        publicSearchRevision: revision,
      },
    },
  }),
})

function publishSearch(loseAcknowledgement: boolean) {
  return async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/iu.test(config.mongoDb))
      throw new Error('Use an isolated test database.')
    const sessionId = randomUUID()
    const channelId = randomUUID()
    const otherChannelId = randomUUID()
    const turn = randomUUID()
    const storedAt = quotedAt
    const shared = {
      userId,
      teamId,
      firstMessage: '',
      lastActiveAt: storedAt,
      createdAt: storedAt,
      messageCount: 0,
      generalAccess: 'none' as const,
    }
    const bot: AgentConversation = {
      ...shared,
      sessionId,
      title: 'Library Bot',
      avatar: 'bot',
      agentRuntime: ENGINE,
      runtimeId: runtime,
    }
    const chat: AgentConversation = {
      ...shared,
      title: '',
      sessionId: channelId,
      kind: 'channel',
      agentSessionIds: [sessionId],
      participantIds: [userId],
    }
    const earlier = {
      engine: config.mexericaEngineEnabled,
      jwt: config.auth.jwtSecret,
      search: config.mexericaDirectSearch,
      policy: config.mexericaWebsearch,
    }
    const markdown = 'The doors open at noon\\. [1](<https://library.example/hours>)'

    await connectDb()
    config.mexericaEngineEnabled = true
    config.mexericaDirectSearch = {
      enabled: true,
      installationCapMicros: 5_000_000,
      teamCaps: new Map(),
    }
    config.mexericaWebsearch = { ...earlier.policy, blockedDomains: [], allowedDomains: [] }
    config.auth.jwtSecret = randomUUID()
    setSystemTime(quotedAt)
    const noFetch = spyOn(globalThis, 'fetch').mockRejectedValue(
      new Error('Unexpected HTTP request.'),
    )
    const run = createAgentRun(userId, sessionId, randomUUID(), undefined, {
      channelIds: [channelId],
    })

    try {
      await agentConversations().insertMany([
        bot,
        chat,
        {
          ...chat,
          sessionId: otherChannelId,
          group: true,
          participantIds: [userId, otherUserId],
        },
      ])
      const query = 'When does the library open?'
      const draft = { userId, teamId, signInId: randomUUID(), maxCostMicros: 3_000_000, query }
      const offer = await previewPublicSearch(chat, draft)
      const offered = await agentConversations().findOne({ sessionId: channelId })

      if (!offered) throw new Error('Expected the private chat.')
      const { consent } = await confirmPublicSearch(offered, { ...draft, offerId: offer.offerId })

      await channelChat.postChannelMessage(chat, {
        id: offer.offerId,
        text: query,
        metadata: {
          version: 1,
          source: 'nuphos',
          sentAt: storedAt.toISOString(),
          sender: { type: 'user', id: userId, displayName: 'Owner' },
        },
        signedIn: true,
        publicSearch: consent,
      })
      agentRuns.set(run.key, run)
      const prepared = await preparePreviewTurn(
        {
          run,
          sessionId,
          teamId,
          userId,
          actorUserId: userId,
          origin: 'trigger',
          locale: 'en-US',
          firstMessage: bot.firstMessage,
          endpoint: {
            provider: ENGINE,
            runtimeId: runtime,
            url: 'wss://engine.invalid',
            authKey: '',
          },
          messages: [
            {
              id: offer.offerId,
              role: 'user',
              metadata: systemSender(publicSearchNoticeId(channelId, offer.offerId), 'Anthropic'),
              parts: [{ type: 'text', text: query }],
            },
          ],
        },
        turn,
      )
      const engine = prepared.accessOptions.engine

      if (!engine) throw new Error('Expected a public search grant.')
      const tokenArgs = {
        userId,
        teamId,
        sessionId,
        conversationOwnerUserId: userId,
        apiOrigin: 'https://server.invalid',
        turnKey: turn,
        turnOrigin: 'trigger' as const,
        engine,
      }
      const bearer = await mintPreviewMcpToken(tokenArgs)
      const request = (name: string, args: object, token = bearer, team = teamId) =>
        agentSessions.request(`/${sessionId}/teams/${team}/mcp-tools`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name, arguments: args },
          }),
        })

      async function denied(response: Response) {
        if (response.status === 200)
          expect(await response.json()).toMatchObject({ result: { isError: true } })
        else expect([401, 403]).toContain(response.status)
      }

      const claim = { v: 1, runtime, connection, model, revision }
      const post = { channelId, text: markdown }
      const searchPost = { sessionId: channelId, messageId: offer.offerId }
      const differentOwner = await mintPreviewMcpToken({
        ...tokenArgs,
        userId: otherUserId,
        conversationOwnerUserId: otherUserId,
      })
      const differentTeam = await mintPreviewMcpToken({ ...tokenArgs, teamId: otherTeamId })
      const differentChannel = await mintPreviewMcpToken({
        ...tokenArgs,
        engine: { ...engine, channels: [otherChannelId] },
      })
      const unavailable = await mintPreviewMcpToken({
        ...tokenArgs,
        engine: { ...engine, publicSearch: 'blocked' },
      })

      await denied(await request('channel_post', post))
      await denied(await request('channel_post', { ...post, channelId: otherChannelId }))
      for (const [token, team, target] of [
        [differentOwner, teamId, channelId],
        [differentTeam, otherTeamId, channelId],
        [differentChannel, teamId, otherChannelId],
        [unavailable, teamId, channelId],
      ]) {
        await denied(await request('engine_public_search', claim, token, team))
        await denied(await request('channel_post', { ...post, channelId: target }, token, team))
      }
      for (const name of [
        'engine_authorize',
        'channel_read',
        'request_user_decision',
        'update_self',
        'plugin_destinations',
      ]) {
        expect(await (await request(name, { channelId, runtimeId: runtime })).json()).toMatchObject(
          {
            result: { isError: true, content: [{ type: 'text', text: `Unknown tool: ${name}` }] },
          },
        )
      }

      await agentMessages().updateOne(searchPost, { $unset: { publicSearchConsent: '' } })
      await denied(await request('engine_public_search', claim))
      await denied(await request('channel_post', post))
      await agentMessages().updateOne(searchPost, { $set: { publicSearchConsent: consent } })

      const claimed = await request('engine_public_search', claim)

      expect(await claimed.json()).toMatchObject({
        id: 1,
        jsonrpc: '2.0',
        result: { structuredContent: { query, channel: channelId } },
      })
      expect(await agentMessages().findOne(searchPost)).toMatchObject({
        publicSearchClaimed: true,
        publicSearchClaimedTurn: turn,
      })
      await denied(await request('engine_public_search', claim))
      await denied(await request('channel_post', { ...post, channelId: otherChannelId }))
      await denied(
        await request('channel_post', { ...post, channelId: otherChannelId }, differentChannel),
      )
      await agentMessages().updateOne(searchPost, { $unset: { publicSearchConsent: '' } })
      await denied(await request('channel_post', post))
      await agentMessages().updateOne(searchPost, { $set: { publicSearchConsent: consent } })
      agentRuns.delete(run.key)
      await denied(await request('channel_post', post))
      agentRuns.set(run.key, run)

      const nextTurn = randomUUID()
      const nextBearer = await mintPreviewMcpToken({
        ...tokenArgs,
        turnKey: nextTurn,
        engine: { ...engine, turn: nextTurn },
      })

      await agentConversations().updateOne(
        { sessionId },
        { $set: { 'claudeCodePreviewContext.activeTurnKey': nextTurn } },
      )
      await denied(await request('channel_post', post))
      await denied(await request('channel_post', post, nextBearer))
      await agentConversations().updateOne(
        { sessionId },
        { $set: { 'claudeCodePreviewContext.activeTurnKey': turn } },
      )
      expect(await agentMessages().findOne(searchPost)).not.toHaveProperty(
        'publicSearchPostConsumed',
      )

      const realPost = channelChat.postAsAgent
      const failedAcknowledgement = loseAcknowledgement
        ? spyOn(channelChat, 'postAsAgent').mockImplementation(async (...args) => {
            await realPost(...args)
            throw new Error('Publication acknowledgement lost.')
          })
        : undefined

      try {
        const attempts = await Promise.all(
          Array.from({ length: 4 }, () => request('channel_post', post)),
        )
        const replies = (await Promise.all(attempts.map((response) => response.json()))) as {
          result: { content: { text: string }[]; isError?: boolean }
        }[]
        const receipts = replies.filter(({ result }) => result.isError !== true)

        expect(receipts).toHaveLength(loseAcknowledgement ? 0 : 1)
        expect(replies.filter(({ result }) => result.isError === true)).toHaveLength(
          loseAcknowledgement ? 4 : 3,
        )
        if (failedAcknowledgement) expect(failedAcknowledgement).toHaveBeenCalledTimes(1)
        else {
          const [receipt] = receipts

          expect(receipt).toMatchObject({
            id: 1,
            jsonrpc: '2.0',
            result: { structuredContent: { posted: true } },
          })
          expect(receipt?.result.content).toEqual([expect.objectContaining({ type: 'text' })])
          expect(JSON.parse(receipt?.result.content[0]?.text ?? 'null')).toEqual({ posted: true })
        }
      } finally {
        failedAcknowledgement?.mockRestore()
      }
      await denied(await request('channel_post', post))
      expect(await agentMessages().findOne(searchPost)).toMatchObject({
        publicSearchPostConsumed: true,
      })
      const channel = await getConversationWithMessages(channelId, userId, teamId)
      const timeline = channel?.messages.map(serializeMessageDoc)

      expect(timeline).toEqual([
        expect.objectContaining({ id: offer.offerId, parts: [{ type: 'text', text: query }] }),
        expect.objectContaining({
          role: 'user',
          parts: [{ type: 'text', text: markdown }],
          metadata: expect.objectContaining({
            source: 'agent.thread',
            sender: expect.objectContaining({
              type: 'agent',
              id: sessionId,
              displayName: bot.title,
            }),
          }),
        }),
      ])
      expect(
        await agentMessages().countDocuments({ sessionId: { $in: [sessionId, otherChannelId] } }),
      ).toBe(0)
      expect(noFetch).not.toHaveBeenCalled()
    } finally {
      noFetch.mockRestore()
      agentRuns.delete(run.key)
      config.mexericaEngineEnabled = earlier.engine
      config.auth.jwtSecret = earlier.jwt
      config.mexericaDirectSearch = earlier.search
      config.mexericaWebsearch = earlier.policy
      setSystemTime()
      const sessions = { sessionId: { $in: [sessionId, channelId, otherChannelId] } }

      await agentMessages().deleteMany(sessions)
      await agentConversations().deleteMany(sessions)
      await closeDb()
    }
  }
}

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'the MCP route claims an approved search and publishes one cited post despite competing requests',
  publishSearch(false),
)

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'a search post cannot be repeated when its publication acknowledgement is lost',
  publishSearch(true),
)
