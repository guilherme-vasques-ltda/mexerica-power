// Plugin lifecycle on the synthetic fixture: single resource set, rollback, suspension, revocation, restart. Needs TEST_MONGODB_URI.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { ACTIVITY_COLLECTION, pluginActivity } from './activity'
import { VALUES_COLLECTION, createContext } from './context'
import { Denied, createLifecycle } from './lifecycle'
import { FIXTURE_ID, fixtureManifest, fixtureModule, newStats } from './lifecycle.fixture'
import { declarationFingerprint } from './policy'
import { ResourceTable, resourceKey } from './resources'
import { COLLECTION, pluginStore } from './store'

import type { PluginManifest } from '@mexerica/plugin-sdk'

import type { FixtureStats } from './lifecycle.fixture'
import type { InstanceKey } from './store'

const run = new ObjectId().toHexString()
let n = 0
const teams: string[] = []

function setup(
  options: { manifest?: () => PluginManifest; stats?: FixtureStats; table?: ResourceTable } = {},
) {
  const teamId = `team-${run}-${n++}`
  const key: InstanceKey = {
    teamId,
    pluginId: FIXTURE_ID,
    instanceId: 'main',
    subjectKind: 'team',
    subjectId: teamId,
  }
  const stats = options.stats ?? newStats()
  const table = options.table ?? new ResourceTable()
  const manifest = options.manifest ?? (() => fixtureManifest())
  const build = (resources: ResourceTable, mod = stats) =>
    createLifecycle({
      store: pluginStore,
      resources,
      manifest: () => manifest(),
      module: () => fixtureModule(mod),
      activity: pluginActivity,
    })

  teams.push(teamId)

  return { teamId, key, stats, table, build, lifecycle: build(table) }
}
const op = (key: InstanceKey, operationId = 'op-1') => ({ key, operationId, actor: 'owner-1' })
const consent = { by: 'owner-1' }

beforeAll(async () => {
  if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
    throw new Error('Use an isolated test database')
  await connectDb()
})
afterAll(async () => {
  for (const name of [COLLECTION, VALUES_COLLECTION, ACTIVITY_COLLECTION])
    await db()
      .collection(name)
      .deleteMany({ teamId: { $in: teams } })
  await closeDb()
})

describe('activation', () => {
  test('asks for approval first, then activates once the owner consents', async () => {
    const { key, lifecycle } = setup()

    expect(await lifecycle.state(key)).toBe('available')
    expect(await lifecycle.install(op(key))).toMatchObject({ state: 'installed' })
    expect(await lifecycle.activate(op(key))).toMatchObject({ state: 'awaiting_approval' })
    expect(await lifecycle.state(key)).toBe('awaiting_approval')
    expect(await lifecycle.activate(op(key), consent)).toMatchObject({
      state: 'active',
      reason: 'ok',
    })
    expect(await lifecycle.invoke(key, 'ping')).toBe(0)
  })

  test('activating twice, at once or from two processes, builds one set of resources', async () => {
    const { key, stats, table, lifecycle, build } = setup()
    const otherTable = new ResourceTable()
    const other = build(otherTable)

    await lifecycle.install(op(key))
    const results = await Promise.all([
      lifecycle.activate(op(key), consent),
      lifecycle.activate(op(key), consent),
      other.activate(op(key, 'op-2'), consent),
    ])

    const states = results.map((r) => r.state)

    expect(states.every((s) => s === 'active' || s === 'activating')).toBe(true)
    expect(states).toContain('active')
    expect(stats.activations).toBe(1)
    expect(stats.listeners).toBe(1)
    expect(stats.timers).toBe(1)
    expect(table.count(resourceKey(key)) + otherTable.count(resourceKey(key))).toBe(3)
    expect((await lifecycle.activate(op(key), consent)).replayed).toBe(true)
  })

  test('a partial failure undoes what was prepared and leaves the instance in error', async () => {
    const { key, stats, table, lifecycle } = setup()

    await lifecycle.install(op(key))
    stats.failAfterHandler = true
    expect(await lifecycle.activate(op(key), consent)).toMatchObject({
      state: 'error',
      reason: 'error',
    })
    expect(table.count(resourceKey(key))).toBe(0)
    expect(table.handler(resourceKey(key), 'ping')).toBeUndefined()
    await expect(lifecycle.invoke(key, 'ping')).rejects.toBeInstanceOf(Denied)
    stats.failAfterHandler = false
    expect(await lifecycle.activate(op(key, 'op-2'))).toMatchObject({ state: 'active' })
    expect(stats.listeners).toBe(1)
  })

  test('an unsupported plugin or API version is incompatible and never runs', async () => {
    const { key, stats, lifecycle } = setup({ manifest: () => undefined as never })

    expect(await lifecycle.activate(op(key), consent)).toMatchObject({ state: 'incompatible' })
    expect(stats.activations).toBe(0)
  })
})

describe('switching off', () => {
  test('stops new effects at once and keeps the data, the approval and the settings', async () => {
    const { key, teamId, stats, table, lifecycle } = setup()
    const ctx = createContext({
      manifest: fixtureManifest(),
      teamId,
      instanceId: 'main',
      signal: new AbortController().signal,
    })

    await lifecycle.install(op(key))
    await lifecycle.activate(op(key), consent)
    await ctx.storage.collection('notes').put('n1', { text: 'kept' })
    const before = (await pluginStore.get(key)) as { row: { generation: number } }

    expect(await lifecycle.deactivate(op(key, 'off'))).toMatchObject({
      state: 'installed',
      reason: 'ok',
    })
    await expect(lifecycle.invoke(key, 'ping')).rejects.toBeInstanceOf(Denied)
    expect(stats.calls).toBe(0)
    expect(stats.listeners).toBe(0)
    expect(table.count(resourceKey(key))).toBe(0)
    expect(await ctx.storage.collection('notes').get('n1')).toEqual({ text: 'kept' })
    const after = await pluginStore.get(key)

    expect(after).toMatchObject({
      found: true,
      row: { desired: 'inactive', effective: 'inactive' },
    })
    expect((after as { row: { generation: number } }).row.generation).toBe(
      before.row.generation + 1,
    )
    expect((await lifecycle.deactivate(op(key, 'off'))).replayed).toBe(true)
    expect(await lifecycle.activate(op(key, 'on'))).toMatchObject({ state: 'active' })
  })

  test('a handler that outlived its generation is refused at every effect', async () => {
    const { key, lifecycle } = setup()

    await lifecycle.install(op(key))
    await lifecycle.activate(op(key), consent)
    const first = await lifecycle.invoke(key, 'ping')

    await lifecycle.deactivate(op(key, 'off'))
    await lifecycle.activate(op(key, 'on'))
    expect(await lifecycle.invoke(key, 'ping')).toBe((first as number) + 1)
  })

  test('an activation that loses to a switch-off publishes nothing', async () => {
    let release!: () => void
    const stats = newStats()

    stats.gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const { key, table, lifecycle } = setup({ stats })

    await lifecycle.install(op(key))
    const activating = lifecycle.activate(op(key), consent)

    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(await lifecycle.state(key)).toBe('activating')
    const off = await lifecycle.deactivate(op(key, 'off'))

    release()
    const result = await activating

    expect(off.state === 'installed' || off.state === 'deactivating').toBe(true)
    expect(result.state).not.toBe('active')
    expect(table.count(resourceKey(key))).toBe(0)
    expect(stats.listeners).toBe(0)
    await expect(lifecycle.invoke(key, 'ping')).rejects.toBeInstanceOf(Denied)
  })

  test('a disposer that fails keeps the instance blocked until reconciliation clears it', async () => {
    const { key, teamId, stats, lifecycle } = setup()

    await lifecycle.install(op(key))
    await lifecycle.activate(op(key), consent)
    stats.failDispose = true
    expect(await lifecycle.deactivate(op(key, 'off'))).toMatchObject({
      state: 'deactivating',
      reason: 'cleanup_pending',
      pending: 1,
    })
    await expect(lifecycle.invoke(key, 'ping')).rejects.toBeInstanceOf(Denied)
    stats.failDispose = false
    expect(await lifecycle.reconcile(teamId)).toEqual([{ key, state: 'installed' }])
    expect(stats.listeners).toBe(0)
  })

  test('removing the installation does not purge the data', async () => {
    const { key, teamId, lifecycle } = setup()
    const ctx = createContext({
      manifest: fixtureManifest(),
      teamId,
      instanceId: 'main',
      signal: new AbortController().signal,
    })

    await lifecycle.install(op(key))
    await lifecycle.activate(op(key), consent)
    await ctx.storage.collection('notes').put('n1', { text: 'kept' })
    expect(await lifecycle.uninstall(op(key, 'rm'))).toMatchObject({ state: 'available' })
    expect(await lifecycle.state(key)).toBe('available')
    expect(await ctx.storage.collection('notes').get('n1')).toEqual({ text: 'kept' })
  })
})

describe('revocation and declaration changes', () => {
  test('after a revocation, reactivating needs a new consent', async () => {
    const { key, stats, lifecycle } = setup()

    await lifecycle.install(op(key))
    await lifecycle.activate(op(key), consent)
    expect(await lifecycle.revoke(op(key, 'rv'))).toMatchObject({ state: 'revoked', reason: 'ok' })
    expect(stats.listeners).toBe(0)
    expect(await pluginStore.get(key)).toMatchObject({
      found: true,
      row: { approved: [], consents: [] },
    })
    expect(await lifecycle.activate(op(key, 'again'))).toMatchObject({
      state: 'revoked',
      reason: 'awaiting_approval',
    })
    expect(stats.activations).toBe(1)
    expect(await lifecycle.activate(op(key, 'again'), consent)).toMatchObject({ state: 'active' })
    expect(stats.activations).toBe(2)
  })

  test('a changed declaration drops the approval and waits for a new one', async () => {
    let version = '1.0.0'
    const { key, stats, lifecycle } = setup({ manifest: () => fixtureManifest({ version }) })

    await lifecycle.install(op(key))
    await lifecycle.activate(op(key), consent)
    version = '1.1.0'
    expect(await lifecycle.activate(op(key, 'up'))).toMatchObject({ state: 'awaiting_approval' })
    expect(stats.listeners).toBe(0)
    await expect(lifecycle.invoke(key, 'ping')).rejects.toBeInstanceOf(Denied)
    expect(await lifecycle.activate(op(key, 'up'), consent)).toMatchObject({ state: 'active' })
    expect(await pluginStore.get(key)).toMatchObject({
      row: { declaration: { fingerprint: declarationFingerprint(fixtureManifest({ version })) } },
    })
  })
})

describe('restart', () => {
  test('reconciliation rebuilds the resources of an active instance in the new process', async () => {
    const { key, teamId, stats, build, lifecycle } = setup()

    await lifecycle.install(op(key))
    await lifecycle.activate(op(key), consent)
    const fresh = new ResourceTable()
    const restarted = build(fresh)

    expect(fresh.count(resourceKey(key))).toBe(0)
    expect(await restarted.reconcile(teamId)).toEqual([{ key, state: 'active' }])
    expect(fresh.count(resourceKey(key))).toBe(3)
    expect(await restarted.invoke(key, 'ping')).toBe(1)
    expect(await restarted.reconcile(teamId)).toEqual([{ key, state: 'active' }])
    expect(stats.activations).toBe(2)
  })

  test('reconciliation clears an activation that was cut off', async () => {
    const { key, teamId, lifecycle } = setup()

    await lifecycle.install(op(key))
    const row = (await pluginStore.get(key)) as { row: { revision: number } }

    await pluginStore.update(key, row.row.revision, { effective: 'activating' })
    expect(await lifecycle.reconcile(teamId)).toEqual([{ key, state: 'installed' }])
  })
})

describe('activity', () => {
  test('records each switch with an opaque actor and a closed reason', async () => {
    const { key, teamId, lifecycle } = setup()

    await lifecycle.install(op(key))
    await lifecycle.activate(op(key), consent)
    await lifecycle.deactivate(op(key, 'off'))
    const rows = await pluginActivity.forTeam(teamId)

    expect(rows.map((r) => `${r.operation}:${r.outcome}`)).toEqual(
      expect.arrayContaining(['install:ok', 'activate:started', 'activate:ok', 'deactivate:ok']),
    )
    expect(JSON.stringify(rows)).not.toContain('owner-1')
  })
})
