import { randomUUID } from 'node:crypto'

import { expect, setSystemTime, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { postChannelMessage } from '@/lib/agent/channel-chat'
import { agentConversations, agentMessages, getConversationWithMessages } from '@/lib/agent/db'
import { systemSender } from '@/lib/agent/message-metadata'
import { agentRuns } from '@/lib/agent/run-admission'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { closeDb, connectDb } from '@/lib/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useRedis } from '@/lib/test/doubles/redis'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { agentSessions } from '@/routes/agent-sessions'
import { preparePreviewTurn } from '@/routes/agent/chat-preview-prepare'
import { serializeMessageDoc } from '@/routes/agent/errors'
import { createAgentRun } from '@/routes/agent/run-registry'

import { publicSearchNoticeId } from './public-search-notice'
import { confirmPublicSearch, previewPublicSearch } from './public-search-preview'
import { ENGINE } from './report'

import type { AgentConversation } from '@/lib/agent/db'

const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const connection = `engine-${randomUUID()}`
const runtime = `local_${userId}_device_${ENGINE}_${connection}`
const revision = randomUUID()
const model = 'claude-haiku-4-5-20251001'
const quotedAt = new Date('2026-12-20T12:00:00Z')

useIdentity({ getTeamMembership: async () => ({ role: 'EDITOR', team: { id: teamId } }) })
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

test.skipIf(!process.env.TEST_MONGODB_URI)(
  'the MCP route claims an approved search and publishes its cited Markdown in a private Bot chat',
  async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/iu.test(config.mongoDb))
      throw new Error('Use an isolated test database.')
    const sessionId = randomUUID()
    const channelId = randomUUID()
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
      await agentConversations().insertMany([bot, chat])
      const query = 'When does the library open?'
      const draft = { userId, teamId, signInId: randomUUID(), maxCostMicros: 3_000_000, query }
      const offer = await previewPublicSearch(chat, draft)
      const offered = await agentConversations().findOne({ sessionId: channelId })

      if (!offered) throw new Error('Expected the private chat.')
      const { consent } = await confirmPublicSearch(offered, { ...draft, offerId: offer.offerId })

      await postChannelMessage(chat, {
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
            url: 'ws://engine.invalid',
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
      const bearer = await mintPreviewMcpToken({
        userId,
        teamId,
        sessionId,
        conversationOwnerUserId: userId,
        apiOrigin: 'https://server.invalid',
        turnKey: turn,
        turnOrigin: 'trigger',
        engine: prepared.accessOptions.engine,
      })
      const request = (name: string, args: object) =>
        agentSessions.request(`/${sessionId}/teams/${teamId}/mcp-tools`, {
          method: 'POST',
          headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name, arguments: args },
          }),
        })

      const unrelated = await request('channel_post', { channelId: randomUUID(), text: markdown })

      expect(await unrelated.json()).toMatchObject({ result: { isError: true } })
      const claim = { v: 1, runtime, connection, model, revision }
      const claimed = await request('engine_public_search', claim)
      const wasPosted = await request('channel_post', { channelId, text: markdown })

      expect([await claimed.json(), await wasPosted.json()]).toMatchObject([
        { id: 1, jsonrpc: '2.0', result: { structuredContent: { query, channel: channelId } } },
        { id: 1, jsonrpc: '2.0', result: { content: [{ type: 'text', text: '{"posted":true}' }] } },
      ])
      expect(await (await request('engine_public_search', claim)).json()).toMatchObject({
        result: { isError: true },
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
      expect(await agentMessages().countDocuments({ sessionId })).toBe(0)
      expect(noFetch).not.toHaveBeenCalled()
    } finally {
      noFetch.mockRestore()
      agentRuns.delete(run.key)
      config.mexericaEngineEnabled = earlier.engine
      config.auth.jwtSecret = earlier.jwt
      config.mexericaDirectSearch = earlier.search
      config.mexericaWebsearch = earlier.policy
      setSystemTime()
      await agentMessages().deleteMany({ sessionId: { $in: [sessionId, channelId] } })
      await agentConversations().deleteMany({ sessionId: { $in: [sessionId, channelId] } })
      await closeDb()
    }
  },
)
