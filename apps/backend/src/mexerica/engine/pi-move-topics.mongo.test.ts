// A move to Pi or back with something in its way: a write that fails at each step, a topic being opened.
import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { agentDevices } from '@/lib/agent/devices/store'
import {
  buildPendingUserMessage,
  clearPendingUserMessages,
  enqueuePendingUserMessage,
} from '@/lib/agent/pending-messages'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { setBotTopicModel } from '@/mexerica/bot-topics/repick'
import { whileTopicsHeld } from '@/mexerica/bot-topics/reserve'
import { createBotTopic } from '@/mexerica/bot-topics/store'
import { withMexericaAiModels } from '@/mexerica/pi-mexerica-ai'

import { piMoveOffer } from './pi-offer'
import { returnFromPi } from './pi-return'
import { piOnFor } from './pi-switch'
import { ENGINE, engineReport } from './report'
import { engineStore, switchEngine } from './switch'
import { useEnabledEngine } from './test-enabled'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'

useEnabledEngine()

type Bot = AgentConversation & { teamId: string }
type Side = 'pi' | typeof ENGINE

const { nodeEnv } = config
const userId = new ObjectId().toHexString()
const teamId = new ObjectId().toHexString()
const deviceId = `desk-${randomUUID()}`
const instanceId = `engine-${randomUUID()}`
const engineId = localRuntimeId({ userId, deviceId, provider: ENGINE, instanceId })
const piId = localRuntimeId({ userId, deviceId, provider: 'pi' })
const models = ['first', 'second']
const profile = { instanceId, label: 'Built-in', kind: 'managed' as const, model: 'first', models }

const instance = (provider: Side): LocalRuntimeInstance => ({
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
    online: true,
    ...(provider === 'pi'
      ? { mexericaAi: true as const }
      : {
          instanceId,
          engine: { ...profile, origin: 'embedded' as const, version: '1.8.0' },
        }),
  },
})
const catalog = async () => [instance(ENGINE), instance('pi')]
const deps = {
  ...engineStore,
  catalog,
  models: async () => withMexericaAiModels({ models: [] }, models),
}

async function add(extra: Partial<AgentConversation>) {
  const sessionId = randomUUID()

  await agentConversations().insertOne({
    sessionId,
    userId,
    teamId,
    title: 'Release notes',
    firstMessage: '',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
    agentRuntime: ENGINE,
    runtimeId: engineId,
    initialSessionConfig: { model: 'second' },
    generalAccess: 'none',
    ...extra,
  })

  return sessionId
}
const row = async (sessionId: string) => (await agentConversations().findOne({ sessionId })) as Bot
const move = (sessionId: string, to: Side, over: Partial<typeof deps> = {}) =>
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
const offer = (sessionId: string) =>
  piMoveOffer(
    { userId, teamId, sessionId },
    { ...engineStore, read: (request) => agentConversations().findOne(request), catalog },
  )
/** Where the Agent and every topic of it are. */
const places = async (bot: string) => {
  const rows = await agentConversations()
    .find({ $or: [{ sessionId: bot }, { botTopicOf: bot }] })
    .toArray()

  return [...new Set(rows.map(({ runtimeId }) => runtimeId))]
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('an Agent and its topics change together', () => {
  beforeAll(async () => {
    await connectDb()
    const date = new Date()

    await users().insertOne({
      _id: new ObjectId(userId),
      name: 'Example',
      username: userId,
      email: `${userId}@example.invalid`,
      language: 'en',
      avatarURL: '',
      createdAt: date,
      updatedAt: date,
    })
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Test',
      avatarUrl: '',
      ownerID: new ObjectId(userId),
      contactEmails: [],
      createdAt: date,
      updatedAt: date,
      members: [{ userId: new ObjectId(userId), role: 'ADMINISTRATOR', joinedAt: date }],
    })
    await agentDevices().insertOne({
      deviceId,
      userId,
      label: 'Desk',
      platform: 'linux',
      allowLocalExec: false,
      createdAt: date,
      updatedAt: date,
    })
  })
  beforeEach(async () => {
    config.mexericaPi = 'everyone'
    // One server and no Redis: its own memory is what reserves a conversation.
    config.nodeEnv = 'development'
    const conn = randomUUID()

    await runtimePresenceStore().claim(userId, deviceId, conn, {
      conn,
      seenAt: Date.now(),
      status: {
        agents: {},
        mexericaEngine: engineReport.parse({
          version: 1,
          build: '1.8.0',
          profiles: [{ ...profile, ready: true, botTopicRelay: 1 }],
        }),
      },
    })
  })
  afterEach(async () => {
    config.mexericaPi = 'off'
    config.nodeEnv = nodeEnv
    await agentConversations().deleteMany({ teamId })
  })
  afterAll(async () => {
    await agentDevices().deleteMany({ userId })
    await users().deleteOne({ _id: new ObjectId(userId) })
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await closeDb()
  })

  const TOPICS = 3

  for (const to of ['pi', ENGINE] as const)
    for (let step = 1; step <= TOPICS + 1; step++)
      test(`to ${to}, cut at write ${String(step)}: what is offered next ends it`, async () => {
        const bot = await add({ avatar: 'codaba' })

        for (let at = 0; at < TOPICS; at++) await add({ botTopicOf: bot })
        if (to === ENGINE) await move(bot, 'pi')
        let writes = 0
        const write: typeof engineStore.write = async (...args) => {
          if (++writes === step) throw new Error('Database unavailable')

          return engineStore.write(...args)
        }

        await expect(move(bot, to, { write })).rejects.toThrow('Database unavailable')
        // The way back is there whatever the switches say.
        if (to === ENGINE) config.mexericaPi = 'off'
        const next = await offer(bot)

        expect(next).toMatchObject({ to: to === 'pi' ? 'pi' : 'engine', ready: true })
        expect('unfinished' in next!).toBe(to === ENGINE && step > 1)
        await switchEngine({ ...next!, userId, teamId, sessionId: bot }, deps)
        expect(await places(bot)).toEqual([to === 'pi' ? piId : engineId])
        // Nothing is left to end, and asking once more changes nothing.
        await expect(move(bot, to)).rejects.toMatchObject({ code: 'conversation_busy' })
        config.mexericaPi = 'everyone'
        expect(await offer(bot)).not.toHaveProperty('unfinished')
      })

  test('a way to Pi that was cut can still be undone once the way there is switched off', async () => {
    const bot = await add({ avatar: 'codaba' })

    for (let at = 0; at < TOPICS; at++) await add({ botTopicOf: bot })
    let writes = 0

    await expect(
      move(bot, 'pi', {
        write: async (...args) => {
          if (++writes === 3) throw new Error('Database unavailable')

          return engineStore.write(...args)
        },
      }),
    ).rejects.toThrow('Database unavailable')
    config.mexericaPi = 'off'
    const next = await offer(bot)

    expect(next).toMatchObject({ to: 'engine', unfinished: true })
    await switchEngine({ ...next!, userId, teamId, sessionId: bot }, deps)
    expect(await places(bot)).toEqual([engineId])
    expect(await offer(bot)).toBeNull()
  })

  const both = { agents: { pi: { cli: { installed: true } } }, mexericaEngine: { profiles: [{}] } }
  const report = (over = {}) =>
    returnFromPi(userId, deviceId, both as never, {
      catalog,
      move: (request) => switchEngine(request, { ...deps, ...over }),
      retryMs: 5,
    })

  test('a computer hears yes only for someone in a team on the list', async () => {
    config.mexericaPi = 'teams'
    config.mexericaPiTeams = [teamId]
    try {
      expect(await piOnFor(userId)).toBe(true)
      expect(await piOnFor(new ObjectId().toHexString())).toBe(false)
      config.mexericaPi = 'off'
      expect(await piOnFor(userId)).toBe(false)
    } finally {
      config.mexericaPiTeams = []
    }
  })

  test('switched off, an Agent and its topics go back by themselves once idle', async () => {
    const bot = await add({ avatar: 'codaba' })
    const born = await add({ avatar: 'codaba', agentRuntime: 'pi', runtimeId: piId })

    await add({ botTopicOf: bot })
    await move(bot, 'pi')
    await report()
    expect(await places(bot)).toEqual([piId])
    config.mexericaPi = 'off'
    let tries = 0
    const idle: typeof engineStore.idle = async (...args) => {
      if (++tries < 3) throw new AppError(409, 'conversation_busy', 'Busy')

      return engineStore.idle(...args)
    }

    await report({ idle })
    expect([tries, await places(bot)]).toEqual([3, [engineId]])
    expect(await places(born)).toEqual([piId])
  })

  for (const [name, model] of [
    ['a model only Pi has', 'anthropic/claude-opus'],
    ['a model of the same name from another connection', 'openrouter/second'],
    ['no model of its own', 'default'],
  ])
    test(`switched off, an Agent on ${name} stays on Pi with its topics`, async () => {
      const bot = await add({ avatar: 'codaba' })

      await add({ botTopicOf: bot })
      await move(bot, 'pi')
      await agentConversations().updateOne(
        { sessionId: bot },
        { $set: { initialSessionConfig: { model } } },
      )
      config.mexericaPi = 'off'
      await report()

      expect(await places(bot)).toEqual([piId])
      expect((await row(bot)).initialSessionConfig).toEqual({ model })
      // Its owner can still take it back, on the AI it had there.
      await move(bot, ENGINE)
      expect((await row(bot)).initialSessionConfig?.model).toBe('second')
    })

  test('switched off, a topic on a model only Pi has waits there while its Agent goes back', async () => {
    const bot = await add({ avatar: 'codaba' })
    const topic = await add({ botTopicOf: bot })

    await move(bot, 'pi')
    await agentConversations().updateOne(
      { sessionId: topic },
      { $set: { initialSessionConfig: { model: 'anthropic/claude-opus' } } },
    )
    config.mexericaPi = 'off'
    await report()

    expect((await row(bot)).runtimeId).toBe(engineId)
    expect((await row(topic)).runtimeId).toBe(piId)
    expect((await row(topic)).initialSessionConfig?.model).toBe('anthropic/claude-opus')
  })

  test('a topic that waits takes the model its owner chooses, with what was said in it', async () => {
    const bot = await add({ avatar: 'codaba' })
    const topic = await add({
      botTopicOf: bot,
      agentRuntime: 'pi',
      runtimeId: piId,
      messageCount: 2,
      botTopicModel: { runtimeId: piId, modelId: 'anthropic/claude-opus' },
    })
    const pick = { runtimeId: engineId, modelId: 'first' }

    await agentDevices().updateOne({ deviceId }, { $set: { carriedPi: true } })
    await enqueuePendingUserMessage(
      userId,
      topic,
      buildPendingUserMessage({ renderedText: 'hello', source: 'app', actorUserId: userId }),
    )
    await runtimePresenceStore().claim(userId, deviceId, 'held', {
      conn: 'held',
      seenAt: Date.now(),
      status: {
        ...(await runtimePresenceStore().get(userId, deviceId))!.status!,
        agents: { pi: { cli: { installed: true, loggedIn: true, bundled: true } } } as never,
      },
    })
    await expect(setBotTopicModel(await row(bot), topic, pick)).rejects.toMatchObject({
      code: 'topic_started',
    })
    config.mexericaPi = 'off'
    await setBotTopicModel(await row(bot), topic, pick)
    await clearPendingUserMessages(userId, topic)

    expect(await row(topic)).toMatchObject({
      runtimeId: engineId,
      messageCount: 2,
      botTopicModel: pick,
      initialSessionConfig: { model: 'first' },
    })
  })

  test('a topic its owner put on Pi is not one a cut return left there', async () => {
    const bot = await add({ avatar: 'codaba' })
    const topic = await add({ botTopicOf: bot })

    await move(bot, 'pi')
    await expect(
      move(bot, ENGINE, {
        write: async (filter, ...rest) => {
          if (filter.sessionId === topic) throw new Error('Database unavailable')

          return engineStore.write(filter, ...rest)
        },
      }),
    ).rejects.toThrow('Database unavailable')
    expect(await offer(bot)).toMatchObject({ unfinished: true })
    await setBotTopicModel(await row(bot), topic, { runtimeId: engineId, modelId: 'first' })
    // And then back to Pi, by choice: its models are not there to be asked for.
    await agentConversations().updateOne(
      { sessionId: topic },
      { $set: { agentRuntime: 'pi', runtimeId: piId } },
    )
    expect(await offer(bot)).toMatchObject({ to: 'pi' })
    config.mexericaPi = 'off'
    expect(await offer(bot)).toBeNull()
  })

  /** Moves the Agent to Pi and, once its topics were read and before anything is written, does `meanwhile`. */
  const moveDuring = async <T>(bot: string, meanwhile: (seen: Bot) => Promise<T>) => {
    const seen = await row(bot)
    let asked: Promise<PromiseSettledResult<T>[]> | undefined

    await move(bot, 'pi', {
      write: async (...args) => {
        asked ??= Promise.allSettled([meanwhile(seen)])
        await Bun.sleep(150)
        const written = await engineStore.write(...args)

        // With no model of its own to look up on a computer that is not there.
        await agentConversations().updateOne(
          { sessionId: bot },
          { $unset: { initialSessionConfig: '' } },
        )

        return written
      },
    })

    return (await asked)![0]!
  }

  test('a topic opened while its Agent goes to Pi starts on Pi', async () => {
    const bot = await add({ avatar: 'codaba' })

    await add({ botTopicOf: bot })
    const opened = await moveDuring(bot, (seen) => createBotTopic(seen))

    expect(opened.status).toBe('fulfilled')
    expect(await agentConversations().countDocuments({ botTopicOf: bot })).toBe(2)
    expect(await places(bot)).toEqual([piId])
  })

  test('a topic is not put on the engine its Agent is leaving', async () => {
    const bot = await add({ avatar: 'codaba' })
    const topic = await add({ botTopicOf: bot, agentRuntime: 'codex', runtimeId: 'other' })
    const chosen = await moveDuring(bot, (seen) =>
      setBotTopicModel(seen, topic, { runtimeId: engineId, modelId: 'first' }),
    )

    expect(chosen).toMatchObject({ status: 'rejected', reason: { code: 'model_unavailable' } })
    expect((await row(topic)).runtimeId).toBe('other')
  })

  test('an Agent whose topic is being opened waits to move, then takes it along', async () => {
    const bot = await add({ avatar: 'codaba' })

    await whileTopicsHeld(await row(bot), async () => {
      await expect(move(bot, 'pi')).rejects.toMatchObject({ code: 'conversation_busy' })
      await add({ botTopicOf: bot })
    })
    expect(await places(bot)).toEqual([engineId])
    await move(bot, 'pi')
    expect(await places(bot)).toEqual([piId])
  })
})
