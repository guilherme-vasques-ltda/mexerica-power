// Switching off with work in flight: abort, dropped late results and visible cleanup failures. Needs TEST_MONGODB_URI.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'

import { ACTIVITY_COLLECTION, pluginActivity } from './activity'
import { Denied, createLifecycle } from './lifecycle'
import { FIXTURE_ID, fixtureManifest } from './lifecycle.fixture'
import { ResourceTable } from './resources'
import { COLLECTION, pluginStore } from './store'

import type { ActivationHost, LifecycleDeps } from './lifecycle'
import type { InstanceKey } from './store'

const run = new ObjectId().toHexString()
const teams: string[] = []
const consent = { by: 'owner-1' }
const op = (key: InstanceKey, operationId = 'op') => ({ key, operationId, actor: 'owner-1' })

async function active(
  activate: (host: ActivationHost) => void,
  onStop?: LifecycleDeps['onStop'],
  resources = new ResourceTable(),
) {
  const teamId = `team-${run}-${teams.length}`
  const key: InstanceKey = {
    teamId,
    pluginId: FIXTURE_ID,
    instanceId: 'main',
    subjectKind: 'team',
    subjectId: teamId,
  }
  const lifecycle = createLifecycle({
    store: pluginStore,
    resources,
    manifest: () => fixtureManifest(),
    module: () => ({ activate }),
    activity: pluginActivity,
    onStop,
  })

  teams.push(teamId)
  await lifecycle.install(op(key))
  expect(await lifecycle.activate(op(key), consent)).toMatchObject({ state: 'active' })

  return { key, teamId, lifecycle }
}

beforeAll(async () => {
  if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
    throw new Error('Use an isolated test database')
  await connectDb()
})
afterAll(async () => {
  for (const name of [COLLECTION, ACTIVITY_COLLECTION])
    await db()
      .collection(name)
      .deleteMany({ teamId: { $in: teams } })
  await closeDb()
})

test('an action in flight is aborted, and switching on again does not let it finish', async () => {
  const seen: string[] = []
  let started = () => {}
  let finish = () => {}
  const running = new Promise<void>((resolve) => {
    started = resolve
  })
  const hold = new Promise<void>((resolve) => {
    finish = resolve
  })
  const { key, lifecycle } = await active((host) => {
    host.handler('slow', async (_input, guard) => {
      host.signal.addEventListener('abort', () => seen.push('aborted'))
      started()
      await hold
      await guard().then(
        () => seen.push('effect'),
        () => seen.push('refused'),
      )

      return 'late'
    })
    host.handler('quick', () => 'ok')
  })
  const call = lifecycle.invoke(key, 'slow').catch((error: unknown) => error)

  await running
  await lifecycle.deactivate(op(key, 'off'))
  expect(await call).toBeInstanceOf(Denied)
  expect(seen).toEqual(['aborted'])
  await lifecycle.activate(op(key, 'on'))
  finish()
  await Bun.sleep(100)
  expect(seen).toEqual(['aborted', 'refused'])
  expect(await lifecycle.invoke(key, 'quick')).toBe('ok')
})

test('a result that arrives after another process switched the instance off is dropped', async () => {
  let finish = () => {}
  let started = () => {}
  const running = new Promise<void>((resolve) => {
    started = resolve
  })
  const { key, lifecycle } = await active((host) => {
    host.handler('slow', async () => {
      started()
      await new Promise<void>((resolve) => {
        finish = resolve
      })

      return 'late'
    })
  })
  const call = lifecycle.invoke(key, 'slow').catch((error: unknown) => error)

  await running
  const found = await pluginStore.get(key)

  if (!found.found) throw new Error('missing instance')
  await pluginStore.update(key, found.row.revision, {
    desired: 'inactive',
    effective: 'inactive',
    generation: found.row.generation + 1,
  })
  finish()
  expect(await call).toBeInstanceOf(Denied)
})

test('a cleanup that fails keeps the instance blocked until a later stop clears it', async () => {
  let broken = true
  const { key, teamId, lifecycle } = await active(
    (host) => {
      host.handler('quick', () => 'ok')
    },
    async () => {
      if (broken) throw new Error('store unavailable')
    },
  )

  expect(await lifecycle.deactivate(op(key, 'off'))).toMatchObject({
    state: 'deactivating',
    reason: 'cleanup_pending',
    pending: 1,
  })
  await expect(lifecycle.invoke(key, 'quick')).rejects.toBeInstanceOf(Denied)
  expect(await lifecycle.activate(op(key, 'on'))).toMatchObject({ reason: 'conflict' })
  broken = false
  expect(await lifecycle.reconcile(teamId)).toEqual([{ key, state: 'installed' }])
  expect(await lifecycle.activate(op(key, 'on'))).toMatchObject({ state: 'active' })
})

test('another process serves an instance switched on elsewhere, and stops with it', async () => {
  const activate = (host: ActivationHost) => {
    host.handler('run', () => 'ran')
  }
  const anywhere = { adopt: true }
  const { key, lifecycle } = await active(activate)
  const other = createLifecycle({
    store: pluginStore,
    resources: new ResourceTable(),
    manifest: () => fixtureManifest(),
    module: () => ({ activate }),
    activity: pluginActivity,
  })

  await expect(other.invoke(key, 'run')).rejects.toThrow(Denied)
  expect(await other.invoke(key, 'run', undefined, anywhere)).toBe('ran')
  await lifecycle.deactivate(op(key))
  await expect(other.invoke(key, 'run', undefined, anywhere)).rejects.toThrow(Denied)
  await lifecycle.activate(op(key), consent)
  expect(await other.invoke(key, 'run', undefined, anywhere)).toBe('ran')
  await other.deactivate(op(key))
  await other.activate(op(key), consent)
  expect(await lifecycle.invoke(key, 'run', undefined, anywhere)).toBe('ran')
})
