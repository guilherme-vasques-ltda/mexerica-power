import { beforeEach, expect, test } from 'bun:test'

import { config } from '@/config'
import {
  mergeAgentRegistry,
  reportedAgents,
  reportedAgentsKey,
} from '@/lib/agent/devices/agent-registry'
import {
  localRuntimeId,
  localRuntimeUrl,
  parseLocalRuntimeId,
  parseLocalRuntimeUrl,
} from '@/lib/agent/devices/local-runtime/address'
import {
  agentInstanceSchema,
  localRuntimeStatusSchema,
} from '@/lib/agent/devices/local-runtime/protocol'
import {
  listOwnLocalRuntimes,
  resolveLocalRuntimeEndpoint,
} from '@/lib/claude-code-preview/local-runtime-catalog'
import { localRuntimeModels } from '@/lib/claude-code-preview/local-runtime-report'
import {
  IMAGE_PROVIDERS,
  OPENAB_PROVIDERS,
  runsBehindAcpShim,
} from '@/lib/claude-code-preview/runtime-provider'
import { defaultConversationRuntimeId } from '@/lib/claude-code-preview/runtime-routing'

import { requireEmbedded } from './choice'
import { ENGINE, engineCapabilities, externalVersion } from './report'
import { useEnabledEngine } from './test-enabled'

import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'
import type { AgentDevice } from '@/lib/agent/devices/store'
import type { LocalRuntimeCatalogDeps } from '@/lib/claude-code-preview/local-runtime-catalog'

const sourceInstanceId = 'c1712a2a-a151-43a8-8689-41379a928ac1'
const instanceId = 'engine-98a40bb1-94de-49e9-86e7-9c2fdf345301'
const owner = 'user'
const team = 'team'
const ref = { userId: owner, deviceId: 'device', provider: ENGINE, instanceId } as const
const id = localRuntimeId(ref)
const profile = {
  instanceId,
  label: 'My API',
  model: 'sample',
  kind: 'card',
  sourceInstanceId,
  ready: true,
}
const report = { version: 1, build: '1.8.0', profiles: [profile] }
const cli = { installed: true, loggedIn: true }
const externalHost = {
  agents: {
    pi: { cli, version: 'pi 0.8.1', engineOrigin: 'external' as const },
    opencode: { cli, version: '1.2.3' },
  },
  instances: [
    {
      provider: 'opencode' as const,
      instanceId: sourceInstanceId,
      cli,
      label: 'My account',
      version: 'opencode 2.0.0',
      engineOrigin: 'external' as const,
    },
  ],
}
let status: LocalRuntimeStatus

useEnabledEngine()
beforeEach(() => {
  status = localRuntimeStatusSchema.parse({ ...externalHost, mexericaEngine: report })
})

test('the negotiated runtime catalogue only lists enabled models and supports an empty list', async () => {
  for (const models of [['alternate'], []]) {
    const filtered = localRuntimeStatusSchema.parse({
      ...externalHost,
      mexericaEngine: { ...report, profiles: [{ ...profile, models }] },
    })
    const result = await localRuntimeModels(id, undefined, fixture(filtered))

    expect(result.models.map((row) => row.id)).toEqual(models)
  }
})

function fixture(live: LocalRuntimeStatus | undefined = status, platform = 'darwin') {
  const box: AgentDevice = {
    userId: owner,
    deviceId: ref.deviceId,
    label: 'Mac',
    platform,
    allowLocalExec: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    mexericaEngine: status.mexericaEngine,
    agents: mergeAgentRegistry([], reportedAgents(status), status) ?? [],
  }
  const deps: LocalRuntimeCatalogDeps = {
    isMember: async () => true,
    signInRefused: async () => new Set(),
    access: {
      getDevice: async () => box,
      listDevices: async () => [box],
      listBoxes: async () => [],
      listGranted: async () => [],
      findGranted: async () => [],
      role: async () => 'EDITOR',
    },
    getPresence: async () => (live ? { conn: 'active', seenAt: Date.now(), status: live } : null),
  }

  return deps
}

test.each(['darwin', 'linux', 'win32'])(
  'disabled servers ignore live and persisted %s reports without removing external agents',
  async (platform) => {
    const deps = fixture(status, platform)

    config.mexericaEngineEnabled = false
    expect(localRuntimeStatusSchema.parse(status).mexericaEngine).toBeUndefined()
    const listed = await listOwnLocalRuntimes(team, owner, deps)

    expect(listed.map((entry) => entry.provider).sort((a, b) => a.localeCompare(b))).toEqual([
      'opencode',
      'opencode',
      'pi',
    ])
    expect(listed.every((entry) => !entry.local.engine)).toBe(true)
    expect((await localRuntimeModels(id, undefined, deps)).models).toEqual([])
    for (const purpose of ['transport', 'control', 'steer', 'login'] as const)
      await expect(resolveLocalRuntimeEndpoint(team, id, owner, purpose, deps)).rejects.toThrow()
  },
)

test('the previous instancing format stays separate and old hosts need no extension', () => {
  const previous = localRuntimeStatusSchema.omit({ mexericaEngine: true })

  expect(previous.parse(status)).toEqual(externalHost)
  expect(localRuntimeStatusSchema.parse(externalHost)).toEqual(externalHost)
  expect(agentInstanceSchema.safeParse({ ...profile, provider: ENGINE }).success).toBe(false)
  expect(reportedAgents(status).some((item) => item.provider === ENGINE)).toBe(false)
  expect(reportedAgentsKey(status)).not.toEqual(reportedAgentsKey(previous.parse(status)))
  expect(OPENAB_PROVIDERS).not.toContain(ENGINE)
  expect(IMAGE_PROVIDERS).not.toContain(ENGINE)
  expect(runsBehindAcpShim(ENGINE)).toBe(true)
})

test('external origin requires an explicit marker and the exact matching version format', async () => {
  const prior = {
    agents: { pi: { cli, version: 'pi 0.8.1' }, opencode: { cli, version: '1.2.3' } },
  }
  const parsed = localRuntimeStatusSchema.parse(prior)

  expect(reportedAgents(parsed).every((item) => !item.engine)).toBe(true)
  const listed = await listOwnLocalRuntimes(team, owner, fixture(parsed))

  expect(listed.find((entry) => entry.provider === 'pi')?.local.engine).toBeUndefined()
  for (const value of ['pi 1.2.3', 'version 1.2.3', '1.2.3 suffix', '1.2.3\n', 'opencode v1.2']) {
    expect(externalVersion('opencode', { version: value, engineOrigin: 'external' })).toEqual({})
  }
  expect(externalVersion('opencode', { version: 'v2.1.0', engineOrigin: 'external' })).toEqual({
    engine: { origin: 'external', version: 'v2.1.0' },
  })
})

test('an unrecognized, duplicated or incomplete advertisement cannot activate the engine', () => {
  for (const mexericaEngine of [
    { ...report, version: 2 },
    { ...report, build: '' },
    { ...report, profiles: [profile, profile] },
    { ...report, profiles: [{ ...profile, instanceId: sourceInstanceId }] },
    { ...report, profiles: [{ ...profile, sourceInstanceId: instanceId }] },
    { ...report, profiles: [{ ...profile, sourceInstanceId: 'default' }] },
  ]) {
    const read = localRuntimeStatusSchema.parse({ ...externalHost, mexericaEngine })

    expect(read.mexericaEngine).toBeUndefined()
    expect(read.instances).toEqual(externalHost.instances)
  }
})

test('only the prefixed ID names the local engine, with no default or external alias', () => {
  expect(parseLocalRuntimeId(id)).toEqual(ref)
  const url = localRuntimeUrl(ref, team)

  expect(parseLocalRuntimeUrl(url)).toEqual({ ...ref, teamId: team, actorId: owner })
  for (const oldId of [
    id.replace(ENGINE, 'pi'),
    id.replace(ENGINE, 'opencode'),
    id.replace(instanceId, sourceInstanceId),
    id.replace(`_${instanceId}`, ''),
  ])
    expect(parseLocalRuntimeId(oldId)).toBeUndefined()
  for (const oldUrl of [
    url.replace(ENGINE, 'pi'),
    url.replace(instanceId, sourceInstanceId),
    url.split('&instance=')[0]!,
  ])
    expect(parseLocalRuntimeUrl(oldUrl)).toBeUndefined()
  expect(() => localRuntimeId({ ...ref, instanceId: undefined })).toThrow()
})

test.each(['darwin', 'linux', 'win32'])(
  'a live %s host selects its own verified model without generic login',
  async (platform) => {
    const deps = fixture(status, platform)
    const catalog = await listOwnLocalRuntimes(team, owner, deps)
    const engine = catalog.find((entry) => entry.id === id)!

    expect(requireEmbedded(engine, owner)).toMatchObject({
      origin: 'embedded',
      version: report.build,
      sourceInstanceId,
    })
    expect(defaultConversationRuntimeId([engine], owner)).toBeUndefined()
    expect(await localRuntimeModels(id, undefined, deps)).toMatchObject({
      models: [{ id: 'sample' }],
    })
    expect((await resolveLocalRuntimeEndpoint(team, id, owner, 'transport', deps)).url).toBe(
      localRuntimeUrl(ref, team),
    )
    await expect(resolveLocalRuntimeEndpoint(team, id, owner, 'login', deps)).rejects.toThrow()
    await expect(
      resolveLocalRuntimeEndpoint(team, id, 'other', 'transport', deps),
    ).rejects.toThrow()
  },
)

test.each(['freebsd', 'android', '', 'windows'])(
  'an unsupported platform (%s) cannot list or open an engine',
  async (platform) => {
    const deps = fixture(status, platform)

    expect((await listOwnLocalRuntimes(team, owner, deps)).some((item) => item.id === id)).toBe(
      false,
    )
    await expect(resolveLocalRuntimeEndpoint(team, id, owner, 'transport', deps)).rejects.toThrow()
  },
)

test('saved origin and version outlive the host but they cannot authorize a session', async () => {
  for (const deps of [
    { ...fixture(), getPresence: async () => null },
    fixture(localRuntimeStatusSchema.parse(externalHost)),
  ]) {
    const instances = await listOwnLocalRuntimes(team, owner, deps)
    const embedded = instances.find((item) => item.provider === ENGINE)!

    expect(embedded.local).toMatchObject({
      online: false,
      engine: { origin: 'embedded', version: '1.8.0' },
    })
    expect(instances.find((item) => item.provider === 'pi')?.local.engine).toEqual({
      origin: 'external',
      version: '0.8.1',
    })
    expect(
      instances.find((item) => item.local.instanceId === sourceInstanceId)?.local,
    ).toMatchObject({
      agentLabel: 'My account',
      engine: { origin: 'external', version: '2.0.0' },
    })
    expect(
      instances.find((item) => item.provider === 'opencode' && !item.local.instanceId)?.local
        .engine,
    ).toBeUndefined()
    expect(() => requireEmbedded(embedded, owner)).toThrow()
    await expect(resolveLocalRuntimeEndpoint(team, id, owner, 'transport', deps)).rejects.toThrow()
  }
})

test('the tunnel opens only the live embedded profile and never consults an external instance', async () => {
  const { createLocalTunnelBus } = await import('@/lib/agent/devices/local-runtime/bus')
  const { createMemoryPresenceStore } = await import('@/lib/agent/devices/local-runtime/presence')
  const { DeviceRuntimeSocket } = await import('@/lib/agent/devices/local-runtime/socket')
  const { holderChannel } = await import('@/lib/agent/devices/local-runtime/protocol')
  const bus = createLocalTunnelBus()
  const presence = createMemoryPresenceStore()
  const opened: unknown[] = []

  await bus.subscribe(holderChannel(owner, ref.deviceId), (raw) => {
    const event = JSON.parse(raw) as { t: string }

    if (event.t === 'open') opened.push(event)
  })
  await presence.claim(owner, ref.deviceId, 'one', { conn: 'one', seenAt: Date.now(), status })
  const current = { ...ref, actorId: owner, teamId: team, purpose: 'transport' as const }

  for (const candidate of [
    current,
    { ...current, actorId: 'other' },
    { ...current, instanceId: sourceInstanceId },
    { ...current, purpose: 'exec' as const },
  ]) {
    const socket = new DeviceRuntimeSocket(candidate, { bus, presence })

    await socket.connect()
    socket.close()
  }
  expect(opened).toHaveLength(1)
  expect(opened[0]).toMatchObject({ instanceId, provider: ENGINE, purpose: 'transport' })
  config.mexericaEngineEnabled = false
  const disabled = new DeviceRuntimeSocket(current, { bus, presence })

  await disabled.connect()
  disabled.close()
  expect(opened).toHaveLength(1)
})

test('a live host without an engine differs from a computer that is offline', async () => {
  const online = fixture(localRuntimeStatusSchema.parse(externalHost))
  const offline = { ...fixture(), getPresence: async () => null }

  for (const deps of [online, offline]) {
    const rows = await listOwnLocalRuntimes(team, owner, deps)
    const previous = rows.find((item) => item.provider === ENGINE)!

    expect(previous.local.online).toBe(false)
    expect(previous.local.engine?.profileMissing).toBe(deps === online ? true : undefined)
    expect(() => requireEmbedded(previous, owner)).toThrow()
  }
})

test('only private Linux hosts can offer a dedicated VPS connection', async () => {
  const vps = { ...report, vps: true, profiles: [{ ...profile, sourceInstanceId: undefined }] }
  const live = localRuntimeStatusSchema.parse({ mexericaEngine: vps, agents: {} })

  for (const os of ['linux', 'darwin']) {
    const rows = await listOwnLocalRuntimes(team, owner, fixture(live, os))
    const entry = rows.find((item) => item.provider === ENGINE)

    expect(entry?.local.engine?.vps).toBe(os === 'linux' ? true : undefined)
  }
  const paired = localRuntimeStatusSchema.parse({
    agents: {},
    mexericaEngine: { ...report, vps: true },
  })

  expect(paired.mexericaEngine).toBeUndefined()
})

test('the server can take Impossibl or Concentrate AI out of the Engine cards, on by default', () => {
  expect(config.mexericaEngineImpossibl).toBe(true)
  expect(config.mexericaEngineConcentrate).toBe(true)
  expect(engineCapabilities()).not.toHaveProperty('mexericaEngineCardsOff')
  config.mexericaEngineImpossibl = false
  try {
    expect(engineCapabilities()).toMatchObject({
      mexericaEngine: 1,
      mexericaEngineCardsOff: ['impossibl'],
    })
    config.mexericaEngineConcentrate = false
    expect(engineCapabilities()).toMatchObject({
      mexericaEngineCardsOff: ['impossibl', 'concentrate'],
    })
    config.mexericaEngineImpossibl = true
    expect(engineCapabilities()).toMatchObject({ mexericaEngineCardsOff: ['concentrate'] })
    config.mexericaEngineEnabled = false
    expect(engineCapabilities()).toEqual({})
  } finally {
    config.mexericaEngineImpossibl = true
    config.mexericaEngineConcentrate = true
  }
})
