// Plugin instances: isolation, absence versus failure, revisions, export and deletion. Needs TEST_MONGODB_URI.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { MEXERICA_TEAM_DATA } from '../../team-data/registry'
import {
  PLUGIN_PLATFORM_DATA,
  portableInstances,
  restoredRow,
} from '../../team-data/plugin-platform-data'

import { decide, permissionKey } from './policy'
import { COLLECTION, PluginStoreConflict, PluginStoreCorrupt, pluginStore } from './store'

import type { InstanceKey } from './store'

const run = new ObjectId().toHexString()
const teamA = `team-a-${run}`
const teamB = `team-b-${run}`
const alice = `alice-${run}`
const bob = `bob-${run}`
const declaration = { version: '1.0.0', fingerprint: 'fp' }
const key = (
  teamId: string,
  subjectKind: InstanceKey['subjectKind'],
  subjectId: string,
  pluginId = 'acme.notes',
): InstanceKey => ({
  teamId,
  pluginId,
  instanceId: 'main',
  subjectKind,
  subjectId,
})
const teamsMade: string[] = []
const [entry] = PLUGIN_PLATFORM_DATA
const count = (filter: object) => db().collection(COLLECTION).countDocuments(filter)

beforeAll(async () => {
  if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
    throw new Error('Use an isolated test database')
  await connectDb()
})
afterAll(async () => {
  await db()
    .collection(COLLECTION)
    .deleteMany({ teamId: { $in: [teamA, teamB, ...teamsMade] } })
  await closeDb()
})

describe('plugin instance store', () => {
  test('absence is a fact, creation starts inactive and a repeat is a conflict', async () => {
    const k = key(teamA, 'team', teamA)

    expect(await pluginStore.get(k)).toEqual({ found: false })
    const row = await pluginStore.create({ ...k, declaration })

    expect(row).toMatchObject({
      desired: 'inactive',
      effective: 'inactive',
      revision: 1,
      approved: [],
    })
    expect(await pluginStore.get(k)).toMatchObject({ found: true, row: { revision: 1 } })
    await expect(pluginStore.create({ ...k, declaration })).rejects.toBeInstanceOf(
      PluginStoreConflict,
    )
  })

  test('a team id written in capitals reads and writes the same row as its lowercase form', async () => {
    const team = new ObjectId().toHexString()
    const upper = key(team.toUpperCase(), 'team', team)

    teamsMade.push(team)
    await pluginStore.create({ ...upper, declaration })
    expect((await pluginStore.get(key(team, 'team', team))).found).toBe(true)
    expect(await count({ teamId: team })).toBe(1)
    expect(await count({ teamId: team.toUpperCase() })).toBe(0)
    expect(await pluginStore.forTeam(team.toUpperCase())).toHaveLength(1)
    await expect(pluginStore.create({ ...key(team, 'team', team), declaration })).rejects.toThrow()
  })

  test('teams and holders are isolated from each other', async () => {
    await pluginStore.create({ ...key(teamA, 'user', alice), ownerUserId: alice, declaration })
    await pluginStore.create({ ...key(teamB, 'user', alice), ownerUserId: alice, declaration })

    expect((await pluginStore.get(key(teamA, 'user', bob))).found).toBe(false)
    expect((await pluginStore.get(key(teamA, 'bot', alice))).found).toBe(false)
    expect((await pluginStore.get(key(teamB, 'team', teamB))).found).toBe(false)
    expect((await pluginStore.forTeam(teamB)).map((r) => r.subjectId)).toEqual([alice])
  })

  test('a database failure or a corrupt row is an error, never an absence', async () => {
    const k = key(teamA, 'user', bob, 'acme.corrupt')

    await db()
      .collection(COLLECTION)
      .insertOne({ _id: `bad-${run}` as never, ...k, desired: 'nonsense' })
    await expect(pluginStore.get(k)).rejects.toBeInstanceOf(PluginStoreCorrupt)
    const out = await decide(
      {
        store: pluginStore,
        manifests: () => undefined,
        serverAllows: () => true,
      },
      { teamId: teamA, userId: bob },
      {
        pluginId: 'acme.corrupt',
        instanceId: 'main',
        action: { operation: 'read', resource: 'notes' },
      },
    )

    expect(out.allow).toBe(false)
    await db()
      .collection(COLLECTION)
      .deleteOne({ _id: `bad-${run}` as never })
  })

  test('two writers on one revision: one wins, the other gets a conflict', async () => {
    const k = key(teamA, 'team', teamA)
    const results = await Promise.allSettled([
      pluginStore.update(k, 1, {
        desired: 'active',
        approved: [permissionKey({ operation: 'read', resource: 'notes' })],
      }),
      pluginStore.update(k, 1, { desired: 'revoked' }),
    ])

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const lost = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')!

    expect(lost.reason).toBeInstanceOf(PluginStoreConflict)
    expect(await pluginStore.get(k)).toMatchObject({ found: true, row: { revision: 2 } })
    await expect(pluginStore.update(k, 1, { desired: 'active' })).rejects.toBeInstanceOf(
      PluginStoreConflict,
    )
    await expect(pluginStore.update(key(teamA, 'team', 'nobody'), 1, {})).rejects.toBeInstanceOf(
      PluginStoreConflict,
    )
  })

  test('fields over their limit are refused', async () => {
    const many = Array.from({ length: 65 }, (_, i) => `read:r${i}`)

    await expect(
      pluginStore.update(key(teamA, 'team', teamA), 2, { approved: many }),
    ).rejects.toThrow(RangeError)
  })

  test('the registry lists the collection and export carries no grant or credential', async () => {
    expect(MEXERICA_TEAM_DATA.some((e) => e.collection === COLLECTION)).toBe(true)
    expect(entry!.exported).toBe(false)
    await pluginStore.update(key(teamA, 'user', alice), 1, {
      approved: ['read:notes'],
      consents: [{ by: alice, at: new Date(), fingerprint: 'fp' }],
    })
    const portable = await portableInstances(teamA)

    expect(portable).toEqual([
      { pluginId: 'acme.notes', instanceId: 'main', declarationVersion: '1.0.0' },
    ])
    expect(JSON.stringify(portable)).not.toMatch(/approved|denied|consent|alice|fp/)
    const restored = await pluginStore.create({
      ...restoredRow(teamB, portable[0]!),
      instanceId: 'restored',
    })

    expect(restored).toMatchObject({
      desired: 'inactive',
      effective: 'inactive',
      approved: [],
      consents: [],
    })
  })

  test('deleting an account or a team erases only its own rows', async () => {
    await pluginStore.create({ ...key(teamA, 'bot', 'bot-1'), ownerUserId: bob, declaration })
    await pluginStore.create({ ...key(teamB, 'bot', 'bot-2'), ownerUserId: bob, declaration })

    await entry!.eraseAccount!(alice)
    expect(await count({ ownerUserId: alice })).toBe(0)
    expect(await count({ ownerUserId: bob, teamId: { $in: [teamA, teamB] } })).toBe(2)
    expect(await count({ teamId: teamA, subjectKind: 'team' })).toBe(1)

    await entry!.eraseTeam!(teamA)
    expect(await count({ teamId: teamA })).toBe(0)
    expect(await count({ teamId: teamB })).toBe(2)
    await entry!.eraseTeam!(teamB)
    expect(await count({ teamId: teamB })).toBe(0)
  })
})
