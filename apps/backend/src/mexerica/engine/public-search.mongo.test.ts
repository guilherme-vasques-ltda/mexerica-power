import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { agentRuns } from '@/lib/agent/run-admission'
import { closeDb, connectDb } from '@/lib/db'
import { useRedis } from '@/lib/test/doubles/redis'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'
import { stampSignedInPost } from '@/mexerica/notebooks/post'
import { createAgentRun } from '@/routes/agent/run-registry'

import { admitPublicSearch, authorizePublicSearch, requestedPublicSearch } from './public-search'
import { ENGINE } from './report'
import { useEnabledEngine } from './test-enabled'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const owner = '64b000000000000000000011'
const team = '64b000000000000000000012'
const connection = `engine-${randomUUID()}`
const runtime = `local_${owner}_device_mexerica-engine_${connection}`
const revision = randomUUID()
const model = 'claude-haiku-4-5-20251001'
const quotedAt = new Date('2026-12-20T12:00:00Z')

useEnabledEngine()
useRedis({ redisEnabled: () => false, withRedis: async () => null })
const runtimeCatalog = useRuntimeCatalog({
  requireRuntimeInstance: async () => ({
    id: runtime,
    provider: ENGINE,
    label: 'Test',
    status: 'active',
    kind: 'local',
    createdAt: new Date().toISOString(),
    local: {
      ownerUserId: owner,
      deviceId: 'device',
      deviceLabel: 'Test',
      instanceId: connection,
      online: true,
      signedIn: true,
      engine: {
        origin: 'embedded',
        version: '1',
        kind: 'card',
        model,
        publicSearchRevision: revision,
      },
    },
  }),
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('public search claims on MongoDB', () => {
  const previous = config.mexericaWebsearch

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/iu.test(config.mongoDb))
      throw new Error('Use the isolated test database.')
    await connectDb()
    config.mexericaWebsearch = {
      ...previous,
      enabled: true,
      turnCapUsd: 2.3,
      allowedDomains: [],
      blockedDomains: ['denied.example'],
    }
    setSystemTime(quotedAt)
  })

  afterAll(async () => {
    config.mexericaWebsearch = previous
    setSystemTime()
    await closeDb()
  })

  test('only one claimant gets the live owner consent; stale price, actor, and binding get nothing', async () => {
    const sessionId = randomUUID()
    const stream = randomUUID()
    const channel = randomUUID()
    const turn = randomUUID()
    const message = randomUUID()
    const createdAt = new Date()
    const bot: AgentConversation = {
      sessionId,
      teamId: team,
      userId: owner,
      title: 'Test Bot',
      firstMessage: '',
      messageCount: 0,
      createdAt,
      lastActiveAt: createdAt,
      avatar: 'bot',
      agentRuntime: ENGINE,
      runtimeId: runtime,
      claudeCodePreviewContext: {
        activeTurnKey: turn,
        activeTurnOrigin: 'trigger',
        notebookSource: { messageId: message, channelId: channel, streamId: stream },
      },
    }
    const room: AgentConversation = {
      sessionId: channel,
      teamId: team,
      userId: owner,
      title: 'Test chat',
      firstMessage: '',
      messageCount: 1,
      createdAt,
      lastActiveAt: createdAt,
      kind: 'channel',
      agentSessionIds: [sessionId],
      generalAccess: 'none',
      participantIds: [owner],
    }
    const run = createAgentRun(owner, sessionId, stream, undefined, { channelIds: [channel] })
    const grant = { turn, runtime, channels: [channel], publicSearch: true as const }
    const input = { v: 1, runtime, connection, model, revision }
    const context: PreviewToolContext = {
      userId: owner,
      conversationOwnerUserId: owner,
      sessionId,
      teamId: team,
      turnKey: turn,
      callerTurnKey: turn,
      turnOrigin: 'trigger',
      locale: 'en',
    }
    const metadata: MessageMetadata = {
      version: 1,
      source: 'nuphos',
      sentAt: createdAt.toISOString(),
      sender: { id: owner, type: 'user', displayName: 'Test' },
    }
    const text = '/web 2.25 public opening hours'
    const post = { id: message, text, metadata, signedIn: true }

    await agentConversations().insertMany([bot, room])
    agentRuns.set(run.key, run)
    try {
      await expect(
        admitPublicSearch(room, {
          userId: owner,
          teamId: team,
          text,
          signedIn: false,
          plain: true,
        }),
      ).rejects.toThrow()
      runtimeCatalog({
        requireRuntimeInstance: async () => {
          throw new Error('older computer')
        },
      })
      await expect(
        admitPublicSearch(room, { userId: owner, teamId: team, text, signedIn: true, plain: true }),
      ).rejects.toThrow()
      runtimeCatalog()
      config.mexericaWebsearch.turnCapUsd = 0.02
      await expect(
        admitPublicSearch(room, { userId: owner, teamId: team, text, signedIn: true, plain: true }),
      ).rejects.toThrow()
      config.mexericaWebsearch.turnCapUsd = 2.3
      const publicSearch = await admitPublicSearch(room, {
        userId: owner,
        teamId: team,
        text,
        signedIn: true,
        plain: true,
      })

      expect(publicSearch).toMatchObject({ runtime, revision, model })
      await agentMessages().insertOne({
        sessionId: channel,
        userId: owner,
        messageId: message,
        index: 0,
        role: 'user',
        createdAt,
        updatedAt: createdAt,
        parts: [{ type: 'text', text }],
        metadata,
      })
      const scope = { userId: owner, teamId: team, stream, turn }

      expect(await requestedPublicSearch(bot, scope)).toBeUndefined()
      await stampSignedInPost(room, { ...post, publicSearch })
      expect(await requestedPublicSearch(bot, scope)).toBe(revision)
      expect(
        (await authorizePublicSearch(context, grant)({ ...input, revision: randomUUID() })).isError,
      ).toBe(true)
      expect(
        (await authorizePublicSearch({ ...context, userId: 'other' }, grant)(input)).isError,
      ).toBe(true)
      config.mexericaWebsearch.blockedDomains = [
        ...config.mexericaWebsearch.blockedDomains,
        'also-denied.example',
      ]
      expect((await authorizePublicSearch(context, grant)(input)).isError).toBe(true)
      config.mexericaWebsearch.blockedDomains = ['denied.example']
      const postFilter = { sessionId: channel, messageId: message }

      await agentMessages().updateOne(postFilter, {
        $set: { 'publicSearchConsent.priceRevision': 'older-price' },
      })
      expect((await authorizePublicSearch(context, grant)(input)).isError).toBe(true)
      await agentMessages().updateOne(postFilter, { $set: { publicSearchConsent: publicSearch } })

      const claims = await Promise.all(
        Array.from({ length: 4 }, () => authorizePublicSearch(context, grant)(input)),
      )

      expect(claims.filter((claim) => claim.isError)).toHaveLength(3)
      expect(claims.find((claim) => !claim.isError)?.structuredContent).toMatchObject({
        v: 1,
        team,
        payer: owner,
        bot: sessionId,
        query: 'public opening hours',
        channel,
        reservedCostMicros: 2_238_160,
        maxOutputTokensPerSample: 512,
        blockedDomains: ['denied.example'],
      })
    } finally {
      agentRuns.delete(run.key)
      await agentMessages().deleteMany({ sessionId: channel })
      await agentConversations().deleteMany({ sessionId: { $in: [sessionId, channel] } })
    }
  })
})
