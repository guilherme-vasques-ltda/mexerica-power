import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { closeDb, connectDb } from '@/lib/db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useRedis } from '@/lib/test/doubles/redis'

import { engineTopics } from './pi-move'
import { piMoveOffer } from './pi-offer'
import { ENGINE, engineProfiles, engineReport } from './report'
import { engineStore, switchEngine } from './switch'
import { useEnabledEngine } from './test-enabled'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'

useEnabledEngine()
useRedis({ redisEnabled: () => true, withRedis: async () => null })
useAgentRunStore({
  getActiveAgentRunForSession: async () => null,
  reserveActiveAgentRunForSession: async () => async () => {},
})

const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const deviceId = 'desk'
const PAIR = 'key-acme-a1b2c3'
const instanceId = `engine-${randomUUID()}`
const engineId = localRuntimeId({ userId, deviceId, provider: ENGINE, instanceId })
const piId = localRuntimeId({ userId, deviceId, provider: 'pi' })

/** What the computer reports now: the built-in AI's connection, and what Pi has. */
let computer: {
  online: boolean
  ready: boolean
  pair?: string
  search?: string
  listed: boolean
  models: string[]
  hidden: string[]
  pi: Record<string, string[]>
}

/** As the server reads it from the computer's own report. */
function builtIn(): LocalRuntimeInstance[] {
  const { online, ready, pair, search, listed, models, hidden } = computer
  const report = engineReport.parse({
    version: 1,
    build: '1.8.0',
    profiles: listed
      ? [
          {
            instanceId,
            label: 'Acme',
            kind: 'card',
            model: 'first',
            models,
            hiddenModels: hidden,
            ready,
            piConnection: pair,
            publicSearchRevision: search,
          },
        ]
      : [],
  })

  return engineProfiles(report, 'darwin').map(({ engine, signedIn }) => ({
    id: engineId,
    provider: ENGINE,
    label: 'Acme',
    status: 'active',
    kind: 'local',
    createdAt: '',
    local: {
      deviceId,
      deviceLabel: 'Desk',
      ownerUserId: userId,
      instanceId,
      signedIn,
      online,
      engine,
    },
  }))
}

const catalog = async (): Promise<LocalRuntimeInstance[]> => [
  ...builtIn(),
  {
    id: piId,
    provider: 'pi',
    label: 'Pi',
    status: 'active',
    kind: 'local',
    createdAt: '',
    local: {
      deviceId,
      deviceLabel: 'Desk',
      ownerUserId: userId,
      signedIn: Object.keys(computer.pi).length > 0,
      online: computer.online,
    },
  },
]
const deps = {
  ...engineStore,
  catalog,
  models: async () => ({
    models: Object.entries(computer.pi).flatMap(([id, models]) =>
      models.map((model) => ({ id: `${id}/${model}`, name: model })),
    ),
    controls: {
      effort: [
        { value: 'low', name: 'Low' },
        { value: 'high', name: 'High' },
      ],
      defaultEffort: 'low',
      fast: [],
    },
  }),
}

async function add(extra: Partial<AgentConversation> = {}) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId,
    teamId,
    title: 'Release notes',
    firstMessage: 'Hello',
    messageCount: 12,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    agentRuntime: ENGINE,
    runtimeId: engineId,
    runtimeLabel: 'Acme',
    initialSessionConfig: { model: 'second' },
    generalAccess: 'none',
    ...extra,
  })

  return sessionId
}
const addBot = (extra: Partial<AgentConversation> = {}) => add({ avatar: 'codaba', ...extra })
const row = async (sessionId: string) => (await agentConversations().findOne({ sessionId }))!
const move = (sessionId: string, to: 'pi' | typeof ENGINE) =>
  switchEngine(
    {
      userId,
      teamId,
      sessionId,
      fromRuntimeId: to === 'pi' ? engineId : piId,
      runtimeId: to === 'pi' ? piId : engineId,
    },
    deps,
  )
const offer = (sessionId: string, user = userId) =>
  piMoveOffer(
    { teamId, userId: user, sessionId },
    {
      read: (request) => agentConversations().findOne(request),
      catalog,
      engineTopics,
    },
  )

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'an Agent on a key of the person’s own moves to Pi and back',
  () => {
    beforeAll(async () => {
      await connectDb()
    })
    beforeEach(() => {
      config.mexericaEnginePiMove = true
      computer = {
        online: true,
        ready: true,
        pair: PAIR,
        listed: true,
        models: ['first', 'second'],
        hidden: [],
        pi: { [PAIR]: ['first', 'second'] },
      }
    })
    afterEach(async () => {
      config.mexericaEnginePiMove = false
      await agentConversations().deleteMany({ teamId })
    })
    afterAll(async () => {
      await closeDb()
    })

    test('it goes only to the same key, with its topics, model, effort and folder, and returns', async () => {
      const bot = await addBot()
      const topic = await add({
        botTopicOf: bot,
        initialSessionConfig: { model: 'first' },
        botTopicModel: { runtimeId: engineId, modelId: 'first' },
      })
      const workspace = { kind: 'folder' as const, path: '/work/site', runtimeId: piId }

      await move(bot, 'pi')
      expect(await row(bot)).toMatchObject({
        runtimeId: piId,
        agentRuntime: 'pi',
        messageCount: 12,
        initialSessionConfig: { model: `${PAIR}/second` },
      })
      expect(await row(topic)).toMatchObject({
        runtimeId: piId,
        botTopicModel: { runtimeId: piId, modelId: `${PAIR}/first` },
      })
      await agentConversations().updateOne(
        { sessionId: bot },
        {
          $set: { workspace, initialSessionConfig: { model: `${PAIR}/first`, effort: 'high' } },
        },
      )
      await move(bot, ENGINE)
      expect(await row(bot)).toMatchObject({
        runtimeId: engineId,
        agentRuntime: ENGINE,
        initialSessionConfig: { model: 'first' },
      })
      expect((await row(bot)).workspace).toBeUndefined()
      expect(await row(topic)).toMatchObject({
        runtimeId: engineId,
        botTopicModel: { runtimeId: engineId, modelId: 'first' },
      })
      await move(bot, 'pi')
      expect(await row(bot)).toMatchObject({
        workspace,
        initialSessionConfig: { model: `${PAIR}/first`, effort: 'high' },
      })
    })

    test('without the pair it is refused, even beside the same model on another key', async () => {
      const bot = await addBot()
      const before = await row(bot)

      computer.pair = undefined
      computer.pi = { 'key-other-ffffff': ['first', 'second'] }
      await expect(move(bot, 'pi')).rejects.toMatchObject({ code: 'engine_key_not_in_pi' })
      // Reported, but Pi no longer lists it: nothing else answers in its place.
      computer.pair = PAIR
      await expect(move(bot, 'pi')).rejects.toMatchObject({ code: 'model_not_offered' })
      expect(await row(bot)).toEqual(before)
    })

    test('a key removed from Pi does not hold the Agent there', async () => {
      const bot = await addBot()

      await move(bot, 'pi')
      await agentConversations().updateOne(
        { sessionId: bot },
        { $set: { initialSessionConfig: { model: 'key-other-ffffff/first' } } },
      )
      computer.pair = undefined
      computer.pi = {}
      expect(await offer(bot)).toMatchObject({ to: 'engine', ready: true })
      await move(bot, ENGINE)
      expect(await row(bot)).toMatchObject({
        runtimeId: engineId,
        initialSessionConfig: { model: 'second' },
      })
    })

    test('a key removed from the built-in AI refuses the way back and keeps the Agent on Pi', async () => {
      const bot = await addBot()

      await move(bot, 'pi')
      const before = await row(bot)

      computer.ready = false
      expect(await offer(bot)).toMatchObject({ to: 'engine', ready: false })
      await expect(move(bot, ENGINE)).rejects.toMatchObject({ code: 'engine_unavailable' })
      computer.listed = false
      expect(await offer(bot)).toBeNull()
      await expect(move(bot, ENGINE)).rejects.toMatchObject({ code: 'engine_unavailable' })
      expect(await row(bot)).toEqual(before)
    })

    test('a computer that is off changes nothing, and the move works once it is back', async () => {
      const bot = await addBot()

      for (const to of ['pi', ENGINE] as const) {
        const before = await row(bot)

        computer.online = false
        if (to === 'pi') expect(await offer(bot)).toBeNull()
        else expect(await offer(bot)).toMatchObject({ to: 'engine', ready: false })
        await expect(move(bot, to)).rejects.toMatchObject({ code: 'engine_unavailable' })
        expect(await row(bot)).toEqual(before)
        computer.online = true
        await move(bot, to)
      }
      expect((await row(bot)).runtimeId).toBe(engineId)
    })

    test('a model the owner hid stays with the Agent that uses it, both ways', async () => {
      const bot = await addBot()

      computer.models = ['first']
      computer.hidden = ['second']
      computer.pi = { [PAIR]: ['first', 'second'] }
      expect(await offer(bot)).toMatchObject({ to: 'pi', models: ['second'] })
      await move(bot, 'pi')
      await move(bot, ENGINE)
      expect((await row(bot)).initialSessionConfig).toEqual({ model: 'second' })
    })

    test('who has the search confirmed in the chat is told that it stays behind', async () => {
      const bot = await addBot()

      expect(await offer(bot)).not.toHaveProperty('publicSearch')
      computer.search = randomUUID()
      expect(await offer(bot)).toMatchObject({ to: 'pi', publicSearch: true })
    })

    test('the owner alone is told what the Agent can do, and the way there follows the switch', async () => {
      const bot = await addBot()

      await add({ botTopicOf: bot, initialSessionConfig: { model: 'first' } })
      expect(await offer(bot)).toEqual({
        to: 'pi',
        fromRuntimeId: engineId,
        runtimeId: piId,
        ownKey: true,
        ready: true,
        models: ['second', 'first'],
      })
      computer.pair = undefined
      expect(await offer(bot)).toMatchObject({ to: 'pi', ready: false })
      await expect(offer(bot, new ObjectId().toHexString())).rejects.toMatchObject({
        code: 'not_found',
      })
      computer.pair = PAIR
      await move(bot, 'pi')
      config.mexericaEnginePiMove = false
      expect(await offer(bot)).toMatchObject({ to: 'engine', runtimeId: engineId, ready: true })
      await move(bot, ENGINE)
      expect(await offer(bot)).toBeNull()
      expect(
        await offer(await addBot({ agentRuntime: 'pi', runtimeId: piId, runtimeLabel: 'Pi' })),
      ).toBeNull()
    })
  },
)
