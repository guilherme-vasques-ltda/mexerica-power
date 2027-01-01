import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { claimAgentRunForSession } from '@/lib/agent/run-admission'
import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { closeDb, connectDb } from '@/lib/db'
import { useAgentRunStore } from '@/lib/test/doubles/agent-run-store'
import { useRedis } from '@/lib/test/doubles/redis'
import { withMexericaAiModels } from '@/mexerica/pi-mexerica-ai'

import { ENGINE } from './report'
import { engineStore, switchEngine } from './switch'
import { useEnabledEngine } from './test-enabled'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'
import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

useEnabledEngine()
useRedis({ redisEnabled: () => true, withRedis: async () => null })
useAgentRunStore({
  getActiveAgentRunForSession: async () => null,
  reserveActiveAgentRunForSession: async () => async () => {},
})

const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const deviceId = 'desk'
const instanceId = `engine-${randomUUID()}`
const engineId = localRuntimeId({ userId, deviceId, provider: ENGINE, instanceId })
const piId = localRuntimeId({ userId, deviceId, provider: 'pi' })
let online = true

const instance = (provider: 'pi' | typeof ENGINE): LocalRuntimeInstance => ({
  id: provider === 'pi' ? piId : engineId,
  provider,
  label: provider,
  status: 'active',
  kind: 'local',
  createdAt: '',
  local: {
    deviceId,
    deviceLabel: 'Desk',
    ownerUserId: userId,
    signedIn: true,
    online,
    ...(provider === 'pi'
      ? { mexericaAi: true as const }
      : {
          instanceId,
          engine: {
            origin: 'embedded' as const,
            version: '1.8.0',
            kind: 'managed' as const,
            model: 'first',
            models: ['first', 'second'],
          },
        }),
  },
})
const deps: Required<NonNullable<Parameters<typeof switchEngine>[1]>> = {
  ...engineStore,
  catalog: async () => [instance(ENGINE), instance('pi')],
  models: async () => ({
    ...withMexericaAiModels({ models: [{ id: 'own/model', name: 'Own' }] }, ['first', 'second']),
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
    runtimeLabel: ENGINE,
    initialSessionConfig: { model: 'second' },
    generalAccess: 'none',
    ...extra,
  })

  return sessionId
}
const addBot = (extra: Partial<AgentConversation> = {}) =>
  add({
    avatar: 'codaba',
    instructions: 'Organize the releases.',
    compactionSummary: 'Earlier turns',
    mexericaPreviousEngine: { runtimeId: 'older', config: { model: 'nuphos-custom/x' } },
    ...extra,
  })
const addTopic = (bot: string) =>
  add({
    botTopicOf: bot,
    initialSessionConfig: { model: 'first' },
    botTopicModel: { runtimeId: engineId, modelId: 'first' },
  })
const row = async (sessionId: string) => (await agentConversations().findOne({ sessionId }))!
const move = (sessionId: string, to: 'pi' | typeof ENGINE, over: Partial<typeof deps> = {}) =>
  switchEngine(
    {
      userId,
      teamId,
      sessionId,
      fromRuntimeId: to === 'pi' ? engineId : piId,
      runtimeId: to === 'pi' ? piId : engineId,
    },
    { ...deps, ...over },
  )

/** What a move is allowed to leave different once it came back. */
function kept(doc: AgentConversation) {
  const {
    runtimeMigration: _migration,
    settingsRevision: _revision,
    mexericaPiMove: _move,
    previousRuntimeUrls: _urls,
    ...rest
  } = doc

  delete (rest as Record<string, unknown>).settingsHistory

  return rest
}

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'an Agent on the engine moves to Pi and back',
  () => {
    beforeAll(async () => {
      await connectDb()
    })
    beforeEach(() => {
      config.mexericaEnginePiMove = true
      online = true
    })
    afterEach(async () => {
      config.mexericaEnginePiMove = false
      await agentConversations().deleteMany({ teamId })
    })
    afterAll(async () => {
      await closeDb()
    })

    test('three round trips leave the conversation, its settings and its topics as they were', async () => {
      const bot = await addBot()
      const topic = await addTopic(bot)
      const elsewhere = await add({ botTopicOf: bot, agentRuntime: 'codex', runtimeId: 'other' })
      const before = await Promise.all([bot, topic, elsewhere].map(row))

      for (let trip = 0; trip < 3; trip++) {
        expect(await move(bot, 'pi')).toEqual({
          runtimeId: piId,
          runtimeLabel: 'pi',
          agentRuntime: 'pi',
        })
        expect(await row(bot)).toMatchObject({
          runtimeId: piId,
          agentRuntime: 'pi',
          messageCount: 12,
          initialSessionConfig: { model: 'mexerica-ai/second' },
          mexericaPreviousEngine: before[0]!.mexericaPreviousEngine,
        })
        expect(await row(topic)).toMatchObject({
          runtimeId: piId,
          botTopicModel: { runtimeId: piId, modelId: 'mexerica-ai/first' },
        })
        expect((await row(elsewhere)).runtimeId).toBe('other')
        await move(bot, ENGINE)
        const after = await Promise.all([bot, topic, elsewhere].map(row))

        expect(after.map(kept)).toEqual(before.map(kept))
      }
    })

    test('what the person chose on Pi waits for the next time, and never blocks the way back', async () => {
      const bot = await addBot()
      const workspace = { kind: 'folder' as const, path: '/work/site', runtimeId: piId }

      await move(bot, 'pi')
      await agentConversations().updateOne(
        { sessionId: bot },
        {
          $set: { workspace, initialSessionConfig: { model: 'mexerica-ai/first', effort: 'high' } },
          $inc: { messageCount: 4 },
        },
      )
      await move(bot, ENGINE)
      const back = await row(bot)

      expect(back).toMatchObject({ messageCount: 16, initialSessionConfig: { model: 'first' } })
      expect(back.workspace).toBeUndefined()
      await move(bot, 'pi')
      expect(await row(bot)).toMatchObject({
        workspace,
        initialSessionConfig: { model: 'mexerica-ai/first', effort: 'high' },
      })
    })

    test('a busy Agent or topic refuses either way, changes nothing and moves once idle', async () => {
      const bot = await addBot()
      const topic = await addTopic(bot)

      for (const to of ['pi', ENGINE] as const) {
        for (const busy of [bot, topic]) {
          const before = await Promise.all([bot, topic].map(row))
          const release = await claimAgentRunForSession(userId, busy)

          expect(release).toBeFunction()
          await expect(move(bot, to)).rejects.toMatchObject({ code: 'conversation_busy' })
          release?.()
          await agentConversations().updateOne(
            { sessionId: busy },
            { $set: { claudeCodePreviewContext: { activeTurnKey: 'turn' } } },
          )
          await expect(move(bot, to)).rejects.toMatchObject({ code: 'conversation_busy' })
          await agentConversations().updateOne(
            { sessionId: busy },
            { $unset: { claudeCodePreviewContext: '' } },
          )
          expect(await Promise.all([bot, topic].map(row))).toEqual(before)
        }
        await move(bot, to)
      }
      expect((await row(bot)).runtimeId).toBe(engineId)
    })

    test('two requests at once move it once', async () => {
      const bot = await addBot()
      const results = await Promise.allSettled([move(bot, 'pi'), move(bot, 'pi')])

      expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
      expect(await row(bot)).toMatchObject({
        runtimeId: piId,
        mexericaPiMove: { runtimeId: engineId, config: { model: 'second' } },
      })
    })

    test('a computer that is off keeps the Agent where it is, both ways', async () => {
      const bot = await addBot()

      for (const to of ['pi', ENGINE] as const) {
        const before = await row(bot)

        online = false
        await expect(move(bot, to)).rejects.toMatchObject({ code: 'engine_unavailable' })
        // It goes off between the check of what is running and the choice of the destination.
        online = true
        await expect(
          move(bot, to, {
            idle: (row, change, ...rest) =>
              engineStore.idle(
                row,
                () => {
                  online = false

                  return change()
                },
                ...rest,
              ),
          }),
        ).rejects.toMatchObject({ code: 'engine_unavailable' })
        expect(await row(bot)).toEqual(before)
        online = true
        await move(bot, to)
      }
    })

    test('a computer that goes off as its old session ends does not undo the move', async () => {
      const bot = await addBot()
      let asked = 0

      sessionsByConversation.set(`${teamId}:${bot}`, {
        openabSessionId: 'old',
        client: {
          closeSession: async () => {
            asked++
            throw new Error('Computer offline')
          },
        },
      } as unknown as TeamSession)
      await move(bot, 'pi')
      expect(asked).toBe(1)
      expect((await row(bot)).runtimeId).toBe(piId)
      await move(bot, ENGINE)
      expect((await row(bot)).runtimeId).toBe(engineId)
    })

    test('a move cut halfway leaves the Agent on the engine with every topic answering', async () => {
      const bot = await addBot()
      const topics = [await addTopic(bot), await addTopic(bot)]
      let writes = 0
      const cut = move(bot, 'pi', {
        write: async (...args) => {
          if (++writes === 2) throw new Error('Database unavailable')

          return engineStore.write(...args)
        },
      })

      await expect(cut).rejects.toThrow('Database unavailable')
      expect((await row(bot)).runtimeId).toBe(engineId)
      expect((await Promise.all(topics.map(row))).map((topic) => topic.runtimeId)).toEqual([
        piId,
        engineId,
      ])
      await move(bot, 'pi')
      for (const id of [bot, ...topics]) expect((await row(id)).runtimeId).toBe(piId)
      await move(bot, ENGINE)
      for (const id of [bot, ...topics]) expect((await row(id)).runtimeId).toBe(engineId)
    })
  },
)
