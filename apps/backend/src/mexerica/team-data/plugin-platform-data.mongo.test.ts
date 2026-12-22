// Closing an account removes what the person owns in the plugin platform, and nothing of anyone else. Needs TEST_MONGODB_URI.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { pluginActivity } from '../plugins/platform/activity'
import { VALUES_COLLECTION, createContext } from '../plugins/platform/context'
import { createLifecycle } from '../plugins/platform/lifecycle'
import {
  FIXTURE_ID,
  fixtureManifest,
  fixtureModule,
  newStats,
} from '../plugins/platform/lifecycle.fixture'
import { ResourceTable } from '../plugins/platform/resources'
import { COLLECTION, pluginStore } from '../plugins/platform/store'

import { PLUGIN_PLATFORM_DATA } from './plugin-platform-data'

import type { InstanceKey } from '../plugins/platform/store'

const run = new ObjectId().toHexString()
const team = `team-${run}`
const other = `other-${run}`
const [u1, u2] = [`user-1-${run}`, `user-2-${run}`]
const manifest = fixtureManifest()
const lifecycle = createLifecycle({
  store: pluginStore,
  resources: new ResourceTable(),
  manifest: () => manifest,
  module: () => fixtureModule(newStats()),
  activity: pluginActivity,
})
const key = (
  teamId: string,
  subjectKind: InstanceKey['subjectKind'],
  subjectId: string,
): InstanceKey => ({ teamId, pluginId: FIXTURE_ID, instanceId: 'main', subjectKind, subjectId })
const open = (teamId: string, ownerUserId?: string) =>
  createContext({
    manifest,
    teamId,
    instanceId: 'main',
    ownerUserId,
    signal: new AbortController().signal,
  })
const entry = (collection: string) => PLUGIN_PLATFORM_DATA.find((e) => e.collection === collection)!
const count = (collection: string, filter: object) =>
  db().collection(collection).countDocuments(filter)

beforeAll(async () => {
  if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
    throw new Error('Use an isolated test database')
  await connectDb()
})
afterAll(async () => {
  for (const name of [COLLECTION, VALUES_COLLECTION])
    await db()
      .collection(name)
      .deleteMany({ teamId: { $in: [team, other] } })
  await closeDb()
})

describe('plugin platform data when an account is closed', () => {
  test('removes the owner’s rows, Bot rows, values and consents; keeps everyone else’s', async () => {
    const teamKey = key(team, 'team', team)

    await lifecycle.install({ key: teamKey, operationId: 'a', actor: u1 })
    await lifecycle.activate({ key: teamKey, operationId: 'b', actor: u1 }, { by: u1 })
    const given = await pluginStore.get(teamKey)

    if (!given.found) throw new Error('missing')
    await pluginStore.update(teamKey, given.row.revision, {
      consents: [
        ...given.row.consents,
        { by: u2, at: new Date(), fingerprint: given.row.declaration.fingerprint },
      ],
    })
    await lifecycle.install({ key: key(team, 'user', u1), operationId: 'd', actor: u1 })
    await lifecycle.install({ key: key(team, 'user', u2), operationId: 'e', actor: u2 })
    await lifecycle.install({
      key: key(team, 'bot', 'bot-1'),
      operationId: 'f',
      actor: u1,
      ownerUserId: u1,
    })
    await lifecycle.install({
      key: key(team, 'bot', 'bot-2'),
      operationId: 'g',
      actor: u2,
      ownerUserId: u2,
    })
    await lifecycle.install({ key: key(other, 'user', u1), operationId: 'h', actor: u1 })
    await open(team).storage.collection('notes').put('n', { who: 'team' })
    await open(team, u1).storage.collection('notes').put('n', { who: 'u1' })
    await open(team, u2).storage.collection('notes').put('n', { who: 'u2' })
    await open(other, u1).storage.collection('notes').put('n', { who: 'u1-other' })

    await entry(COLLECTION).eraseAccount!(u1)
    await entry(VALUES_COLLECTION).eraseAccount!(u1)

    expect(await count(COLLECTION, { teamId: { $in: [team, other] }, ownerUserId: u1 })).toBe(0)
    expect(await count(COLLECTION, { 'consents.by': u1 })).toBe(0)
    expect(await count(COLLECTION, { ownerUserId: u2, teamId: team })).toBe(2)
    expect((await pluginStore.get(teamKey)) as never).toMatchObject({
      found: true,
      row: { consents: [{ by: u2 }] },
    })
    expect(await open(team, u1).storage.collection('notes').get('n')).toBeUndefined()
    expect(await open(other, u1).storage.collection('notes').get('n')).toBeUndefined()
    expect(await open(team, u2).storage.collection('notes').get('n')).toEqual({ who: 'u2' })
    expect(await open(team).storage.collection('notes').get('n')).toEqual({ who: 'team' })
  })

  test('a Bot instance without an owner is refused, so its data could never be left behind', async () => {
    expect(
      await lifecycle.install({ key: key(team, 'bot', 'bot-x'), operationId: 'i', actor: u1 }),
    ).toMatchObject({ reason: 'invalid_input' })
    expect((await pluginStore.get(key(team, 'bot', 'bot-x'))).found).toBe(false)
  })
})
