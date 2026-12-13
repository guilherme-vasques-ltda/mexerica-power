import { expect, test } from 'bun:test'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'

import { whileIdle } from './idle'
import { ENGINE } from './report'
import { switchEngine } from './switch'
import {
  owner,
  bot,
  external,
  embedded,
  sourcePick,
  request,
  installation,
} from './test-installations'

import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

const replacement = installation(ENGINE)

replacement.local.deviceId = 'new-device'
replacement.local.engine!.model = 'new-model'
replacement.local.instanceId = 'engine-7c35c2e9-3c33-4fb9-8151-cf7fb46d104d'
replacement.id = localRuntimeId({
  userId: owner,
  provider: ENGINE,
  deviceId: replacement.local.deviceId,
  instanceId: replacement.local.instanceId,
})

function fixture(entries: RuntimeInstance[] = [external, replacement]) {
  const current = bot('first')

  current.agentRuntime = ENGINE
  current.runtimeId = embedded.id
  current.claudeCodePreview!.runtimeDefaults = { model: 'old-model' }
  current.mexericaPreviousEngine = { runtimeId: external.id, config: sourcePick }
  const action = {
    ...request,
    fromRuntimeId: embedded.id,
    runtimeId: replacement.id,
    recover: true,
  }
  const writes: unknown[] = []
  const closed: string[] = []
  const store: NonNullable<Parameters<typeof switchEngine>[1]> = {
    read: async () => current,
    catalog: async () => entries,
    idle: async (_, run) => run(),
    close: (_, id) => closed.push(id),
    write: async (filter, update) => {
      writes.push({ filter, update })

      return { matchedCount: 1 }
    },
  }

  return { action, current, store, writes, closed }
}

test('explicit recovery uses the new verified model, preserves the transcript and forgets the stale return target', async () => {
  const { action, current, store, writes, closed } = fixture()

  await expect(switchEngine({ ...action, recover: undefined }, store)).rejects.toThrow()
  const changed = await switchEngine(action, store)

  expect(changed).toEqual({
    runtimeId: replacement.id,
    agentRuntime: ENGINE,
    runtimeLabel: replacement.label,
  })
  expect(writes).toMatchObject([
    {
      filter: {
        userId: owner,
        sessionId: current.sessionId,
        runtimeId: embedded.id,
        agentRuntime: ENGINE,
        settingsRevision: { $exists: false },
      },
      update: {
        $set: { initialSessionConfig: { model: 'new-model' } },
        $unset: { claudeCodePreview: '', mexericaPreviousEngine: '' },
      },
    },
  ])
  expect(JSON.stringify(writes)).not.toContain('messageCount')
  expect(closed).toEqual(['first'])
})

test('an available or merely offline profile cannot be replaced through recovery', async () => {
  for (const local of [
    embedded.local,
    { ...embedded.local, online: false },
    { ...embedded.local, online: false, signedIn: false },
    { ...embedded.local, signedIn: null },
  ]) {
    const { action, store, writes } = fixture([{ ...embedded, local }, external])

    await expect(switchEngine({ ...action, runtimeId: external.id }, store)).rejects.toThrow()
    expect(writes).toEqual([])
  }
  const source = installation(ENGINE)

  source.local.signedIn = false
  const { action, store } = fixture([source, replacement])

  expect((await switchEngine(action, store)).runtimeId).toBe(replacement.id)
})

test('recovery checks the current owner, revision, source and destination again', async () => {
  for (const local of [
    { ...replacement.local, ownerUserId: 'other' },
    { ...replacement.local, signedIn: false },
    { ...replacement.local, online: false },
    { ...replacement.local, engine: undefined },
    { ...replacement.local, probeError: 'unavailable' },
  ]) {
    const { action, store, writes } = fixture([{ ...replacement, local }])

    await expect(switchEngine(action, store)).rejects.toThrow()
    expect(writes).toEqual([])
  }
  const { action, current, store, writes, closed } = fixture()

  await expect(switchEngine({ ...action, userId: 'other' }, store)).rejects.toThrow()
  await expect(switchEngine({ ...action, fromRuntimeId: 'stale' }, store)).rejects.toThrow()
  current.agentRuntime = 'opencode'
  await expect(switchEngine(action, store)).rejects.toThrow()
  current.agentRuntime = ENGINE
  expect(writes).toEqual([])
  store.write = async () => ({ matchedCount: 0 })
  await expect(switchEngine(action, store)).rejects.toThrow('idle')
  expect(closed).toEqual([])
})

test('an external recovery honors the exact saved pairing, otherwise requires a marked external OpenCode', async () => {
  const { action, current, store, writes } = fixture()
  const move = { ...action, runtimeId: external.id }

  current.mexericaPreviousEngine!.runtimeId = 'other'
  await expect(switchEngine(move, store)).rejects.toThrow()
  current.mexericaPreviousEngine!.runtimeId = external.id
  await switchEngine(move, store)
  expect(writes).toMatchObject([{ update: { $set: { initialSessionConfig: sourcePick } } }])
  delete current.mexericaPreviousEngine
  store.catalog = async () => [{ ...external, local: { ...external.local, engine: undefined } }]
  await expect(switchEngine(move, store)).rejects.toThrow()
  store.catalog = async () => [external]
  await switchEngine(move, store)
  expect(JSON.stringify(writes[1])).not.toContain('old-model')
})

test('recovery still refuses pending work and checks the other tasks without contacting a missing profile', async () => {
  const { action, current, store, writes } = fixture()
  const child = bot('task')
  const checked: string[] = []

  store.idle = (root, run, _, recover) =>
    whileIdle(
      root,
      run,
      {
        tasks: async () => [child],
        claim: async () => () => undefined,
        running: async () => false,
        queued: async () => false,
        approvals: async (_, id) => {
          checked.push(id)
          if (id === current.sessionId) throw new Error('The previous profile no longer exists')

          return []
        },
      },
      recover,
    )
  current.claudeCodePreviewContext = { activeTurnKey: 'busy' }
  await expect(switchEngine(action, store)).rejects.toThrow('idle')
  delete current.claudeCodePreviewContext
  child.claudeCodePreviewContext = { activeScheduledTriggerId: 'routine' }
  await expect(switchEngine(action, store)).rejects.toThrow('idle')
  delete child.claudeCodePreviewContext
  expect(writes).toEqual([])
  await switchEngine(action, store)
  expect(checked).toEqual(['task'])
})

test('renewed credentials during the idle check invalidate the request, as does a foreign source address', async () => {
  const prior = installation(ENGINE)

  prior.local.signedIn = false
  const { action, current, store, writes } = fixture([prior, replacement])

  store.idle = async (_, change) => {
    prior.local.signedIn = true

    return change()
  }
  await expect(switchEngine(action, store)).rejects.toThrow('not available')
  current.runtimeId = localRuntimeId({
    userId: 'other',
    provider: ENGINE,
    deviceId: prior.local.deviceId,
    instanceId: prior.local.instanceId,
  })
  await expect(
    switchEngine({ ...action, fromRuntimeId: current.runtimeId }, store),
  ).rejects.toThrow('not available')
  expect(writes).toEqual([])
})

test('a removed pair can be replaced without inheriting the former connection settings', async () => {
  const alternate = installation('opencode')

  alternate.local.instanceId = 'c1712a2a-a151-43a8-8689-41379a928ac1'
  alternate.id = localRuntimeId({
    userId: owner,
    provider: 'opencode',
    deviceId: alternate.local.deviceId,
    instanceId: alternate.local.instanceId,
  })
  const { action, store, writes } = fixture([external, alternate])
  const move = { ...action, runtimeId: alternate.id }

  await expect(switchEngine(move, store)).rejects.toThrow()
  store.catalog = async () => [{ ...alternate, local: { ...alternate.local, engine: undefined } }]
  await expect(switchEngine(move, store)).rejects.toThrow()
  store.catalog = async () => [alternate]
  await switchEngine(move, store)
  expect(writes).toMatchObject([
    { update: { $unset: { initialSessionConfig: '', mexericaPreviousEngine: '' } } },
  ])
  expect(JSON.stringify(writes)).not.toContain(sourcePick.model)
})

test('an online host that no longer offers the previous profile allows an explicit replacement', async () => {
  const source = installation(ENGINE)

  source.local.online = false
  source.local.engine = { ...source.local.engine!, profileMissing: true }
  const { action, store } = fixture([source, replacement])

  expect((await switchEngine(action, store)).runtimeId).toBe(replacement.id)
})

test('only a disabled or confirmed signed-out return profile releases a registered pairing', async () => {
  const alternate = installation('opencode')

  alternate.local.deviceId = 'second'
  alternate.id = localRuntimeId({
    userId: owner,
    provider: 'opencode',
    deviceId: alternate.local.deviceId,
    instanceId: alternate.local.instanceId,
  })
  for (const [online, signedIn, status, allowed, probeError] of [
    [true, false, 'active', true],
    [true, true, 'disabled', true],
    [false, false, 'active', false],
    [true, null, 'active', false],
    [true, false, 'active', false, 'unavailable'],
    [true, true, 'active', false],
  ] as const) {
    const saved = {
      ...external,
      status,
      local: { ...external.local, online, signedIn, probeError },
    }
    const { action, store, writes } = fixture([saved, alternate])
    const move = switchEngine({ ...action, runtimeId: alternate.id }, store)

    if (allowed) {
      expect((await move).runtimeId).toBe(alternate.id)
      expect(writes).toMatchObject([
        { update: { $unset: { initialSessionConfig: '', mexericaPreviousEngine: '' } } },
      ])
    } else {
      await expect(move).rejects.toThrow()
      expect(writes).toEqual([])
    }
  }
})
