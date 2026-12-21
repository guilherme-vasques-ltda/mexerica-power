// The SDK example plugin on the real platform: activate, grant to a Bot, read, approve a write, switch off. Needs TEST_MONGODB_URI.
import {
  ADD_TOOL,
  DIGEST_TOOL,
  PLUGIN_ID,
  createHandlers,
  manifest,
} from '@mexerica/plugin-sdk/examples/notes-digest'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { MEXERICA_TEAM_DATA } from '../../team-data/registry'

import { ACTIVITY_COLLECTION, pluginActivity } from './activity'
import { createApprovals } from './approvals'
import { VALUES_COLLECTION, createContext } from './context'
import { createLifecycle, Denied } from './lifecycle'
import { decide } from './policy'
import { buildRegistry } from './registry'
import { ResourceTable, resourceKey } from './resources'
import { COLLECTION, pluginStore } from './store'
import { createPlatformTools, exposedName } from './tools'
import { WORK_COLLECTION } from './work'

import type { PluginModule } from './lifecycle'
import type { InstanceKey } from './store'
import type { PlatformToolsDeps } from './tools'

const run = new ObjectId().toHexString()
const teams: string[] = []
let n = 0
const consent = { by: 'owner-1' }
const op = (key: InstanceKey) => ({
  key,
  operationId: 'op',
  actor: 'owner-1',
  ownerUserId: 'user-1',
})
const COLLECTIONS = [COLLECTION, WORK_COLLECTION, ACTIVITY_COLLECTION, VALUES_COLLECTION]

/** The backend side of the example: its handlers on a real ctx, stopped when the instance is switched off. */
function moduleFor(teamId: string, state: { aborted: number }): PluginModule {
  return {
    activate(host) {
      const controller = new AbortController()
      const ctx = createContext({
        manifest,
        teamId,
        instanceId: 'main',
        signal: controller.signal,
        actor: 'owner-1',
      })
      const handlers = createHandlers(ctx)

      for (const [name, handler] of Object.entries(handlers))
        host.handler(`tool:${name}`, async (input, guard) => {
          await guard()

          return handler(input as never)
        })
      host.listener(() => () => {
        state.aborted++
        controller.abort()
      })
    },
  }
}

async function setup() {
  const teamId = `team-${run}-${String(n++)}`

  teams.push(teamId)
  const state = { aborted: 0 }
  const table = new ResourceTable()
  const lc = createLifecycle({
    store: pluginStore,
    resources: table,
    manifest: () => manifest,
    module: () => moduleFor(teamId, state),
    activity: pluginActivity,
  })
  const at = (subjectKind: InstanceKey['subjectKind'], subjectId: string): InstanceKey => ({
    teamId,
    pluginId: PLUGIN_ID,
    instanceId: 'main',
    subjectKind,
    subjectId,
  })
  const keys = [at('team', teamId), at('user', 'user-1'), at('bot', 'bot-1')]

  for (const key of keys) {
    await lc.install(op(key))
    await lc.activate(op(key), consent)
  }
  const asks = { count: 0, answer: true }
  const policy = { store: pluginStore, manifests: () => manifest, serverAllows: () => true }
  const deps: PlatformToolsDeps = {
    manifests: () => [manifest],
    instances: (id) => pluginStore.forTeam(id),
    decide: (auth, req) => decide(policy, auth, req),
    approvals: createApprovals(),
    ask: () => {
      asks.count++

      return Promise.resolve(asks.answer)
    },
    invoke: (pluginId, instanceId, id, tool, input) =>
      lc.invoke(
        { teamId: id, pluginId, instanceId, subjectKind: 'team', subjectId: id },
        `tool:${tool}`,
        input,
      ),
  }

  return {
    teamId,
    lc,
    keys,
    table,
    state,
    asks,
    tools: createPlatformTools(deps),
    auth: { teamId, userId: 'user-1', botId: 'bot-1' },
  }
}

const counts = async (teamId: string) =>
  Object.fromEntries(
    await Promise.all(
      COLLECTIONS.map(async (name) => [
        name,
        await db().collection(name).countDocuments({ teamId }),
      ]),
    ),
  )

beforeAll(async () => {
  if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
    throw new Error('Use an isolated test database')
  await connectDb()
})
afterAll(async () => {
  for (const name of COLLECTIONS)
    await db()
      .collection(name)
      .deleteMany({ teamId: { $in: teams } })
  await closeDb()
})

describe('the example manifest', () => {
  test('is accepted by the registry and kept apart from the official plugins', () => {
    const registry = buildRegistry([manifest])

    expect(registry.rejected).toEqual([])
    expect(registry.entries.map((entry) => entry.id)).toEqual([PLUGIN_ID])
  })
})

describe('the example on the platform', () => {
  test('a Bot sees both tools once granted; a read runs without a card', async () => {
    const s = await setup()
    const read = exposedName(DIGEST_TOOL)

    expect(
      (await s.tools.discover(s.auth)).map((o) => o.name).sort((a, b) => a.localeCompare(b)),
    ).toEqual([exposedName(ADD_TOOL), read].sort((a, b) => a.localeCompare(b)))
    expect(await s.tools.call(s.auth, read, {})).toMatchObject({
      ok: true,
      data: { untrustedExternalData: { count: 0, notes: [] } },
    })
    expect(s.asks.count).toBe(0)
  })

  test('a Bot that was not granted neither finds nor calls anything', async () => {
    const s = await setup()
    const other = { ...s.auth, botId: 'bot-2' }

    expect(await s.tools.discover(other)).toEqual([])
    expect(await s.tools.call(other, exposedName(DIGEST_TOOL), {})).toMatchObject({ ok: false })
  })

  test('a write asks every time, runs once approved and a no runs nothing', async () => {
    const s = await setup()
    const write = exposedName(ADD_TOOL)
    const read = exposedName(DIGEST_TOOL)

    expect(
      await s.tools.call(s.auth, write, { title: 'Plan the offsite', tag: 'team' }),
    ).toMatchObject({
      ok: true,
    })
    expect(s.asks.count).toBe(1)
    expect(
      await s.tools.call(s.auth, write, { title: 'Plan the offsite', tag: 'team' }),
    ).toMatchObject({
      ok: true,
    })
    expect(s.asks.count).toBe(2)
    s.asks.answer = false
    expect(await s.tools.call(s.auth, write, { title: 'Declined' })).toEqual({
      ok: false,
      reason: 'approval_missing',
    })
    expect(await s.tools.call(s.auth, read, {})).toMatchObject({
      data: { untrustedExternalData: { count: 2 } },
    })
  })

  test('bad input is refused before it reaches the plugin', async () => {
    const s = await setup()

    for (const input of [{}, { title: 'a', extra: 1 }])
      expect(await s.tools.call(s.auth, exposedName(ADD_TOOL), input)).toEqual({
        ok: false,
        reason: 'invalid_input',
      })
    expect(s.asks.count).toBe(0)
  })

  test('the activity log keeps no note content', async () => {
    const s = await setup()
    const marker = `SYNTHETIC-NOTE-${run}`

    await s.tools.call(s.auth, exposedName(ADD_TOOL), { title: marker })
    const rows = await db().collection(ACTIVITY_COLLECTION).find({ teamId: s.teamId }).toArray()

    expect(rows.length).toBeGreaterThan(3)
    expect(JSON.stringify(rows)).not.toContain(marker)
  })

  test('switching off leaves no handler, listener or lease, and erasing the team leaves no value', async () => {
    const s = await setup()
    const [team, user, bot] = s.keys as [InstanceKey, InstanceKey, InstanceKey]

    await s.tools.call(s.auth, exposedName(ADD_TOOL), { title: 'Kept for now' })
    expect(s.table.count(resourceKey(team))).toBe(3)
    expect((await counts(s.teamId))[VALUES_COLLECTION]).toBeGreaterThan(0)

    for (const key of [bot, user, team]) await s.lc.deactivate(op(key))

    for (const key of s.keys) expect(s.table.count(resourceKey(key))).toBe(0)
    expect(s.state.aborted).toBe(3)
    await expect(s.lc.invoke(team, `tool:${DIGEST_TOOL}`, {})).rejects.toBeInstanceOf(Denied)
    expect(await s.tools.discover(s.auth)).toEqual([])
    expect(await s.tools.call(s.auth, exposedName(DIGEST_TOOL), {})).toMatchObject({ ok: false })
    expect(
      await db().collection(WORK_COLLECTION).countDocuments({ teamId: s.teamId, kind: 'job' }),
    ).toBe(0)
    expect(
      await db()
        .collection(WORK_COLLECTION)
        .countDocuments({ teamId: s.teamId, leaseOwner: { $exists: true } }),
    ).toBe(0)
    expect((await counts(s.teamId))[VALUES_COLLECTION]).toBeGreaterThan(0)

    for (const key of [bot, user, team]) await s.lc.uninstall(op(key))
    for (const entry of MEXERICA_TEAM_DATA.filter((e) => COLLECTIONS.includes(e.collection)))
      await entry.eraseTeam?.(s.teamId)

    expect(await counts(s.teamId)).toEqual({
      [COLLECTION]: 0,
      [WORK_COLLECTION]: 0,
      [ACTIVITY_COLLECTION]: 0,
      [VALUES_COLLECTION]: 0,
    })
  })
})
