import { randomBytes, randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { triggerHistory, writeTrigger } from '@/lib/agent/trigger-history'
import { closeDb, connectDb } from '@/lib/db'

import { freshPackage, packageContents } from './model'
import { readPackageRoutines } from './routine-checks'
import { broughtByPackage } from './routine-connections'
import { botPackages, eraseBotPackages, mongoPackageStore as store } from './store'
import { packageArchive } from './test-support'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

const ROUTINE_KEYS = ['rascunhos-do-dia', 'voz-em-dia']
const NOW = new Date('2026-12-23T12:00:00Z')

describe.skipIf(!process.env.TEST_MONGODB_URI)('the real package store', () => {
  let owner = { botId: '', teamId: 'team-fake', ownerId: 'owner-fake' }
  const { manifest, files } = packageArchive()
  const installed = freshPackage(packageContents(manifest, files)!)

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !config.mongoDb.includes('test'))
      throw new Error('Disposable Mongo required')
    await connectDb()
  })
  beforeEach(async () => {
    owner = { ...owner, botId: randomUUID() }
    await store.install(owner, installed, NOW)
  })
  afterEach(async () => {
    await botPackages().deleteMany({ teamId: owner.teamId })
  })
  afterAll(() => closeDb())

  test('installs once and reads only for its owner and team', async () => {
    await store.install(owner, { ...installed, version: '9.0.0' }, NOW)
    expect((await store.read(owner))?.version).toBe('1.0.0')
    expect(await store.read({ ...owner, ownerId: 'other' })).toBeNull()
    expect(await store.read({ ...owner, teamId: 'other' })).toBeNull()
    expect(await store.list(owner.teamId, owner.ownerId)).toEqual([
      { botId: owner.botId, packageId: 'shop-helper', version: '1.0.0' },
    ])
  })

  test('of two changes to one revision, one lands', async () => {
    const results = await Promise.all(
      ['1.1.0', '1.2.0'].map((version) =>
        store.replace(owner, { ...installed, version, revision: 2 }, NOW),
      ),
    )

    expect(results.filter(Boolean)).toHaveLength(1)
  })

  test('goes with the team', async () => {
    await eraseBotPackages({ teamId: owner.teamId })
    expect(await store.read(owner)).toBeNull()
  })

  test('reads only the same Agent’s own package routines with import history', async () => {
    const [drafts, voice] = ROUTINE_KEYS as [string, string]
    const scope = { teamId: owner.teamId, userId: owner.ownerId, targetSessionId: owner.botId }
    const makeRoutine = (key: string, fields: Partial<AgentTrigger> = {}) => ({
      ...scope,
      name: 'My renamed routine',
      triggerType: 'cron' as const,
      cronExpression: '0 9 * * *',
      messageTemplate: 'This is never returned in the routine check.',
      enabled: false,
      createdAt: NOW,
      updatedAt: NOW,
      dedupeKey: `bot-import:${randomBytes(32).toString('hex')}:bot:humanana:${key}`,
      ...fields,
      _id: new ObjectId(),
    })
    const draftsTrigger = makeRoutine(drafts)
    const triggers = [
      draftsTrigger,
      makeRoutine(voice, { teamId: 'another-team' }),
      makeRoutine(voice, { userId: 'another-owner' }),
      makeRoutine(voice, { targetSessionId: 'another-agent' }),
      makeRoutine(voice),
    ]
    const ids = triggers.map(({ _id }) => _id.toHexString())

    try {
      await agentTriggers().insertMany(triggers)
      await triggerHistory().insertMany(
        triggers.map(({ _id, teamId, userId, targetSessionId }, index) => ({
          triggerId: _id.toHexString(),
          teamId,
          userId,
          targetSessionId,
          actorId: userId,
          at: NOW,
          action: 'created',
          via: index === 4 ? 'request' : 'bot_import',
        })),
      )

      expect(
        await readPackageRoutines(owner, {
          ...installed,
          routines: ROUTINE_KEYS,
        }),
      ).toEqual([
        {
          key: drafts,
          state: 'off',
          id: draftsTrigger._id.toHexString(),
          name: 'My renamed routine',
        },
        { key: voice, state: 'unverified' },
      ])
    } finally {
      await Promise.all([
        agentTriggers().deleteMany({ _id: { $in: triggers.map(({ _id }) => _id) } }),
        triggerHistory().deleteMany({ triggerId: { $in: ids } }),
      ])
    }
  })

  test('a deleted routine says so; one moved, never brought or of someone else does not', async () => {
    const [drafts, voice] = ROUTINE_KEYS as [string, string]
    const mover = randomUUID()
    const add = async (key: string) => {
      const trigger: AgentTrigger & { _id: ObjectId } = {
        _id: new ObjectId(),
        teamId: owner.teamId,
        userId: owner.ownerId,
        targetSessionId: owner.botId,
        name: key,
        triggerType: 'cron',
        cronExpression: '0 9 * * *',
        messageTemplate: 'Review.',
        enabled: false,
        createdAt: NOW,
        updatedAt: NOW,
        dedupeKey: `bot-import:${randomBytes(32).toString('hex')}:bot:humanana:${key}`,
      }

      await writeTrigger(
        { after: trigger, by: { actorId: owner.ownerId, via: 'bot_import' } },
        async (session) => {
          await agentTriggers().insertOne(trigger, { session })

          return true
        },
      )

      return trigger
    }
    const read = async (over: Partial<typeof owner> = {}, routines = ROUTINE_KEYS) =>
      (await readPackageRoutines({ ...owner, ...over }, { routines })).map(({ state }) => state)
    const stored = async () =>
      JSON.stringify([
        await agentTriggers().find({ teamId: owner.teamId }).toArray(),
        await triggerHistory().find({ teamId: owner.teamId }).toArray(),
      ])

    try {
      const [first, second] = [await add(drafts), await add(voice)]

      expect(await read()).toEqual(['off', 'off'])
      await writeTrigger(
        { before: second, by: { actorId: owner.ownerId, via: 'request' } },
        async (session) =>
          (await agentTriggers().deleteOne({ _id: second._id }, { session })).deletedCount === 1,
      )
      const before = await stored()

      expect(await read()).toEqual(['off', 'deleted'])
      for (const over of [{ ownerId: 'other' }, { teamId: 'other' }, { botId: mover }])
        expect(await read(over)).toEqual(['unverified', 'unverified'])
      expect(await read({}, [voice, 'never-brought'])).toEqual(['unverified', 'unverified'])
      expect(await stored()).toBe(before)
      await agentTriggers().updateOne({ _id: first._id }, { $set: { targetSessionId: mover } })
      expect(await read()).toEqual(['unverified', 'deleted'])
      expect(await read({ botId: mover })).toEqual(['unverified', 'unverified'])
    } finally {
      await agentTriggers().deleteMany({ teamId: owner.teamId })
      await triggerHistory().deleteMany({ teamId: owner.teamId })
    }
  })

  test('an automation that copies the key of a package routine is not taken for one', async () => {
    const [drafts] = ROUTINE_KEYS as [string, string]
    const add = async (via: 'bot_import' | 'request') => {
      const trigger: AgentTrigger & { _id: ObjectId } = {
        _id: new ObjectId(),
        teamId: owner.teamId,
        userId: owner.ownerId,
        targetSessionId: owner.botId,
        name: drafts,
        triggerType: 'cron',
        cronExpression: '0 9 * * *',
        messageTemplate: 'Review.',
        enabled: true,
        createdAt: NOW,
        updatedAt: NOW,
        dedupeKey: `bot-import:${randomBytes(32).toString('hex')}:bot:humanana:${drafts}`,
      }

      await writeTrigger(
        { after: trigger, by: { actorId: owner.ownerId, via } },
        async (session) => {
          await agentTriggers().insertOne(trigger, { session })

          return true
        },
      )

      return trigger._id.toHexString()
    }
    const brought = (scheduledTriggerId?: string, over: Partial<typeof owner> = {}) => {
      const { botId: sessionId, teamId, ownerId: userId } = { ...owner, ...over }

      return broughtByPackage({ sessionId, teamId, userId, scheduledTriggerId })
    }

    try {
      await store.replace(owner, { ...installed, routines: ROUTINE_KEYS, revision: 2 }, NOW)
      const copied = await add('request')

      expect(await brought(copied)).toBe(false)
      const real = await add('bot_import')

      expect(await brought(real)).toBe(true)
      expect(await brought(copied)).toBe(false)
      expect(await brought()).toBe(false)
      for (const over of [{ ownerId: 'other' }, { teamId: 'other' }, { botId: randomUUID() }])
        expect(await brought(real, over)).toBe(false)
    } finally {
      await agentTriggers().deleteMany({ teamId: owner.teamId })
      await triggerHistory().deleteMany({ teamId: owner.teamId })
    }
  })
})
