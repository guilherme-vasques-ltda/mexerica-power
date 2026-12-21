import { afterAll, beforeAll, describe, expect, setSystemTime, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { agentRuns } from '@/lib/agent/run-admission'
import { installTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { useRedis } from '@/lib/test/doubles/redis'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'
import { stampSignedInPost } from '@/mexerica/notebooks/post'
import { preparePreviewTurn } from '@/routes/agent/chat-preview-prepare'
import { publicSearchRoutes } from '@/routes/agent/routes-public-search'
import { createAgentRun } from '@/routes/agent/run-registry'

import { confirmPublicSearch, previewPublicSearch } from './public-search-preview'
import { authorizePublicSearch, requestedPublicSearch } from './public-search'
import { ENGINE } from './report'
import { useEnabledEngine } from './test-enabled'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { MessageMetadata } from '@/lib/agent/message-metadata'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { AuthVariables } from '@/middleware/auth'
import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-turn'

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
  const previousDirect = config.mexericaDirectSearch
  const previousJwt = config.auth.jwtSecret

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/iu.test(config.mongoDb))
      throw new Error('Use the isolated test database.')
    await connectDb()
    config.mexericaWebsearch = {
      ...previous,
      enabled: false,
      turnCapUsd: 0.02,
      allowedDomains: [],
      blockedDomains: ['denied.example'],
    }
    config.mexericaDirectSearch = {
      enabled: true,
      installationCapMicros: 2_300_000,
      teamCaps: new Map([[team, 2_250_000]]),
    }
    config.auth.jwtSecret = randomUUID()
    setSystemTime(quotedAt)
  })

  afterAll(async () => {
    config.mexericaWebsearch = previous
    config.mexericaDirectSearch = previousDirect
    config.auth.jwtSecret = previousJwt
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
    const text = 'public opening hours'
    const post = { id: message, text, metadata, signedIn: true }
    const draft = {
      userId: owner,
      teamId: team,
      signInId: randomUUID(),
      query: text,
      maxCostMicros: 3_000_000,
    }

    await agentConversations().insertMany([bot, room])
    agentRuns.set(run.key, run)
    try {
      await expect(
        previewPublicSearch(room, { ...draft, userId: 'someone-else' }),
      ).rejects.toThrow()
      runtimeCatalog({
        requireRuntimeInstance: async () => {
          throw new Error('older computer')
        },
      })
      await expect(previewPublicSearch(room, draft)).rejects.toThrow()
      runtimeCatalog()
      config.mexericaDirectSearch.teamCaps.set(team, 0)
      await expect(previewPublicSearch(room, draft)).rejects.toMatchObject({
        code: 'public_search_cost_unverified',
      })
      config.mexericaDirectSearch.teamCaps.set(team, 2_250_000)
      config.mexericaDirectSearch.installationCapMicros = 2_239_999
      await expect(previewPublicSearch(room, draft)).rejects.toThrow()
      config.mexericaDirectSearch.installationCapMicros = 2_300_000
      const preview = await previewPublicSearch(room, draft)

      expect(preview).toMatchObject({
        query: text,
        maxCostMicros: 2_250_000,
        reservedCostMicros: 2_240_000,
        actualCostMicros: null,
      })
      expect(await agentMessages().countDocuments({ sessionId: channel })).toBe(0)
      const offeredRoom = await agentConversations().findOne({ sessionId: channel })

      if (!offeredRoom) throw new Error('Test chat not found.')
      const acceptance = { ...draft, offerId: preview.offerId }

      await expect(
        confirmPublicSearch(offeredRoom, { ...acceptance, query: `${text}?` }),
      ).rejects.toThrow()
      await expect(
        confirmPublicSearch(offeredRoom, { ...acceptance, maxCostMicros: 2_995_000 }),
      ).rejects.toThrow()
      await expect(
        confirmPublicSearch(offeredRoom, { ...acceptance, signInId: randomUUID() }),
      ).rejects.toThrow()
      setSystemTime(preview.expiresAt)
      await expect(confirmPublicSearch(offeredRoom, acceptance)).rejects.toThrow()
      setSystemTime(quotedAt)
      config.mexericaDirectSearch.teamCaps.set(team, 2_239_999)
      await expect(confirmPublicSearch(offeredRoom, acceptance)).rejects.toThrow()
      config.mexericaDirectSearch.teamCaps.set(team, 2_250_000)
      const confirmations = await Promise.allSettled(
        Array.from({ length: 4 }, () => confirmPublicSearch(offeredRoom, acceptance)),
      )
      const confirmed = confirmations.find((entry) => entry.status === 'fulfilled')

      expect(confirmations.filter((entry) => entry.status === 'rejected')).toHaveLength(3)
      if (!confirmed) throw new Error('No confirmation won.')
      const publicSearch = confirmed.value.consent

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
        reservedCostMicros: 2_240_000,
        maxOutputTokensPerSample: 512,
        blockedDomains: ['denied.example'],
      })
    } finally {
      agentRuns.delete(run.key)
      await agentMessages().deleteMany({ sessionId: channel })
      await agentConversations().deleteMany({ sessionId: { $in: [sessionId, channel] } })
    }
  })

  test('the HTTP offer never starts a turn; confirmation delivers only the authorized search', async () => {
    const sessionId = randomUUID()
    const channel = randomUUID()
    const createdAt = new Date()
    const anchor = {
      teamId: team,
      userId: owner,
      title: 'Test',
      firstMessage: '',
      messageCount: 0,
      createdAt,
      lastActiveAt: createdAt,
    }
    const bot: AgentConversation = {
      ...anchor,
      sessionId,
      avatar: 'bot',
      agentRuntime: ENGINE,
      runtimeId: runtime,
    }
    const room: AgentConversation = {
      ...anchor,
      sessionId: channel,
      kind: 'channel',
      agentSessionIds: [sessionId],
      generalAccess: 'none',
      participantIds: [owner],
    }
    const oid = new ObjectId(owner)
    const teamId = new ObjectId(team)
    const app = new Hono<{ Variables: AuthVariables }>()
    const login = randomUUID()
    const base = `/agent/conversations/${channel}/public-search`
    const draft = { v: 1, query: 'public holiday schedule', maxCostMicros: 3_000_000 }
    const post = (
      action: string,
      data: object,
      auth: 'interactive' | 'agent' | 'none' = 'interactive',
    ) =>
      app.request(`${base}/${action}?teamId=${team}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Test-Auth': auth },
        body: JSON.stringify(data),
      })
    let claims = 0
    let delivered = 0
    let busy = false
    const completed = Promise.withResolvers<Awaited<ReturnType<typeof preparePreviewTurn>>>()

    app.use('*', async (c, next) => {
      c.set('userId', owner)
      if (c.req.header('X-Test-Auth') !== 'none') c.set('sessionId', login)
      if (c.req.header('X-Test-Auth') === 'agent') c.set('agentRun', true)
      await next()
    })
    app.onError((err, c) => {
      if (!(err instanceof AppError)) throw err

      return c.json({ code: err.code }, err.status)
    })
    app.route('/agent', publicSearchRoutes)
    await teams().insertOne({
      _id: teamId,
      ownerID: oid,
      name: 'Test',
      avatarUrl: '',
      contactEmails: [],
      members: [{ userId: oid, role: 'ADMINISTRATOR', joinedAt: createdAt }],
      createdAt,
      updatedAt: createdAt,
    })
    await agentConversations().insertMany([bot, room])
    await agentMessages().insertOne({
      sessionId,
      userId: owner,
      messageId: randomUUID(),
      index: 0,
      role: 'user',
      createdAt,
      updatedAt: createdAt,
      parts: [{ type: 'text', text: 'private earlier context' }],
    })
    installTurnRunner({
      claimAgentRunForSession: async () => {
        claims++

        return busy ? null : () => {}
      },
      claimAgentRunOrEnqueue: async () => {
        throw new Error('A confirmed search must not queue.')
      },
      admitChannelTurn: async () => {
        throw new Error('A confirmed search must not wake channel agents.')
      },
      runAgentForTrigger: async (input) => {
        delivered++
        try {
          expect(input.messages).toHaveLength(1)
          expect(input.channelIds).toEqual([channel])
          expect(input.clientResendsRefusal).toBe(false)
          const run = createAgentRun(owner, sessionId, randomUUID(), undefined, {
            channelIds: input.channelIds,
          })
          const args: PreviewChatTurnArgs = {
            ...input,
            run,
            teamId: team,
            actorUserId: owner,
            origin: 'trigger' as const,
            locale: 'en-US',
            endpoint: {
              url: 'ws://example.test',
              authKey: '',
              provider: ENGINE,
              runtimeId: runtime,
            },
          }

          await expect(
            preparePreviewTurn(
              { ...args, messages: [...input.messages, input.messages[0]!] },
              randomUUID(),
            ),
          ).rejects.toMatchObject({ code: 'public_search_unavailable' })
          await expect(
            preparePreviewTurn(
              { ...args, endpoint: { ...args.endpoint, provider: 'claude-code' } },
              randomUUID(),
            ),
          ).rejects.toMatchObject({ code: 'public_search_unavailable' })
          const prepared = await preparePreviewTurn(args, randomUUID())

          completed.resolve(prepared)

          return { status: 'completed', finishReason: 'completed' }
        } catch (error) {
          completed.reject(error)
          throw error
        }
      },
    })
    try {
      const availability = () => app.request(`${base}?teamId=${team}`)

      config.mexericaDirectSearch.enabled = false
      expect(await (await availability()).json()).toEqual({ v: 1, available: false })
      config.mexericaDirectSearch.enabled = true
      config.mexericaDirectSearch.installationCapMicros = 0
      expect(await (await availability()).json()).toEqual({ v: 1, available: false })
      config.mexericaDirectSearch.installationCapMicros = 5_000_000
      config.mexericaDirectSearch.teamCaps.set(team, 0)
      expect(await (await availability()).json()).toEqual({ v: 1, available: false })
      config.mexericaDirectSearch.teamCaps.delete(team)
      const capability = await availability()

      expect(await capability.json()).toEqual({ v: 1, available: true })
      expect(capability.headers.get('Cache-Control')).toBe('private, no-store')
      expect(
        await agentConversations().findOne({
          sessionId: channel,
          publicSearchPreview: { $exists: true },
        }),
      ).toBeNull()
      expect((await post('preview', draft, 'none')).status).toBe(409)
      expect((await post('preview', draft, 'agent')).status).toBe(409)
      expect((await post('preview', { ...draft, maxCostMicros: 5_000_001 })).status).toBe(409)
      const preview = await post('preview', draft)

      expect(preview.status).toBe(200)
      const offer = (await preview.json()) as Awaited<ReturnType<typeof previewPublicSearch>>

      expect(offer).toMatchObject({
        query: draft.query,
        maxCostMicros: draft.maxCostMicros,
        reservedCostMicros: 2_240_000,
        actualCostMicros: null,
      })
      expect(claims).toBe(0)
      expect(await agentMessages().countDocuments({ sessionId: channel })).toBe(0)
      const active = { ...draft, offerId: offer.offerId }

      expect((await post('confirm', { ...active, query: `${draft.query}!` })).status).toBe(409)
      expect(claims).toBe(0)
      const responses = await Promise.all(Array.from({ length: 4 }, () => post('confirm', active)))

      expect(responses.map(({ status }) => status).sort((a, b) => a - b)).toEqual([
        202, 409, 409, 409,
      ])
      expect(await responses.find(({ status }) => status === 202)!.json()).toEqual({
        v: 1,
        status: 'accepted',
        requestId: offer.offerId,
        actualCostMicros: null,
      })
      const prepared = await completed.promise

      expect(prepared).toMatchObject({
        publicSearchRevision: revision,
        message: '',
        attachments: [],
        memory: null,
      })
      expect(prepared.text).not.toContain(draft.query)
      expect(prepared.accessOptions.engine?.channels).toEqual([channel])
      expect(claims).toBe(1)
      expect(delivered).toBe(1)
      expect(
        await agentMessages().countDocuments({ sessionId: channel, signedInPostId: offer.offerId }),
      ).toBe(1)
      await prepared.clearActiveTurn()
      const next = (await (await post('preview', draft)).json()) as typeof offer
      const refused = { ...draft, offerId: next.offerId }

      busy = true
      expect((await post('confirm', refused)).status).toBe(409)
      busy = false
      expect((await post('confirm', refused)).status).toBe(409)
      expect(claims).toBe(2)
      expect(delivered).toBe(1)
      expect(await agentMessages().countDocuments({ sessionId: channel })).toBe(1)
    } finally {
      resetTurnRunner()
      config.mexericaDirectSearch.enabled = true
      config.mexericaDirectSearch.installationCapMicros = 2_300_000
      config.mexericaDirectSearch.teamCaps.set(team, 2_250_000)
      await agentMessages().deleteMany({ sessionId: { $in: [sessionId, channel] } })
      await agentConversations().deleteMany({ sessionId: { $in: [sessionId, channel] } })
      await teams().deleteOne({ _id: teamId })
    }
  })
})
