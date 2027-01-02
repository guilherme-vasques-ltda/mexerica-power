// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Sandbox } from '@insforge/instabox-sdk'
import { describe, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import { normalizeCredentialAccess } from '@/lib/agent/credential-normalize'
import { useAgentDevicePresence } from '@/lib/test/doubles/agent-devices-presence'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'
import { useBoxInstaboxAccount } from '@/lib/test/doubles/box-instabox-account'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useLocalRuntimePresence } from '@/lib/test/doubles/local-runtime-presence'
import { useVaultOpeningsTurn } from '@/lib/test/doubles/vault-openings-turn'
import type { TeamMembership } from '@/lib/identity/types'

import { createMemoryPresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { useAgentSessionsShared } from '@/lib/test/doubles/agent-sessions-shared'
import { useCredentialOptions } from '@/lib/test/doubles/credential-options'
import { emptyConnectorCredentialOptions } from '@/routes/agent/credential-options-connectors'

import type { AgentCredentialAccess } from '@/lib/agent/db'
import type { AgentCredentialOptions } from '@/routes/agent/types'

const options: AgentCredentialOptions = {
  awsRoles: [],
  gcpServiceAccounts: [],
  linodeAccounts: [],
  hetznerAccounts: [],
  tencentAccounts: [],
  aliyunAccounts: [],
  volcengineAccounts: [],
  huaweiAccounts: [],
  azureAccounts: [],
  onpremClusters: [],
  betterStackIntegrations: [],
  uptimeKumaInstances: [],
  linearWorkspaces: [],
  jiraSites: [],
  asanaAccounts: [],
  sentryAccounts: [],
  tailscaleClients: [],
  zeaburProviders: [],
  vantaIntegrations: [],
  secureframeIntegrations: [],
  resendIntegrations: [],
  personalCredentials: [],
  devices: [
    { deviceId: 'mac', label: 'MacBook', platform: 'darwin', available: true },
    { deviceId: 'pc', label: 'Desktop PC', platform: 'win32', available: true },
    { deviceId: 'locked', label: 'Locked', platform: 'darwin', available: true },
    { deviceId: 'asleep', label: 'Asleep', platform: 'darwin', available: false },
    {
      deviceId: 'box',
      label: 'Box',
      platform: 'linux',
      available: false,
      box: { ready: true },
    },
    {
      deviceId: 'broken',
      label: 'Broken box',
      platform: 'linux',
      available: false,
      box: { ready: false },
    },
  ],
  ...emptyConnectorCredentialOptions(),
}

const access: AgentCredentialAccess = {
  awsRoleIds: [],
  gcpServiceAccountIds: [],
  linodeAccountIds: [],
  hetznerAccountIds: [],
  betterStackIntegrationIds: [],
  uptimeKumaInstanceIds: [],
  tailscaleClientIds: [],
  zeaburIds: [],
  vantaIntegrationIds: [],
  secureframeIntegrationIds: [],
  jiraSiteIds: [],
  asanaAccountIds: [],
  deviceIds: ['mac', 'asleep', 'gone', 'box', 'broken', 'locked'],
  updatedAt: new Date(),
  updatedBy: 'u1',
}

let stockShell = false
const fixture = (deviceId: string) => ({
  userId: 'u1',
  deviceId,
  label: deviceId,
  platform: 'linux',
  // A selected computer whose owner allows no commands on it.
  allowLocalExec: deviceId !== 'locked' && (deviceId !== 'stock' || stockShell),
  ...(deviceId === 'stock'
    ? { box: { provider: 'stock' as const, agentOnly: true, teamId: 't1' } }
    : {}),
  createdAt: new Date(),
  updatedAt: new Date(),
  ...(deviceId === 'box'
    ? {
        box: {
          provider: 'instabox' as const,
          teamId: 't1',
          accountId: '65f0000000000000000000a1',
          sandboxId: 'm_paused',
        },
      }
    : {}),
})

useAgentDeviceStore({
  getAgentDevice: (_owner, id) => Promise.resolve(fixture(id)),
  listTeamBoxes: () => Promise.resolve([fixture('box'), fixture('stock')]),
  findGrantedDevices: () => Promise.resolve([]),
})
useIdentity({ getTeamMembership: () => Promise.resolve({ role: 'EDITOR' } as TeamMembership) })
useAgentDevicePresence({ isDevicePresent: () => Promise.resolve(false) })
useBoxInstaboxAccount({ boxConnection: () => Promise.resolve({ apiKey: 'test' }) })

const credentialOptions = useCredentialOptions({
  getAgentCredentialOptions: () => Promise.resolve(options),
})
const credentialAccess = useAgentSessionsShared({
  getAgentCredentialAccess: () => Promise.resolve(access),
})

const presence = createMemoryPresenceStore()

useLocalRuntimePresence({ runtimePresenceStore: () => presence })

const vault = useVaultOpeningsTurn({})

const { localExecToolModule, resolveAvailableLocalExecDevices } = await import('./local-exec')

const ctx = { userId: 'u1', teamId: 't1', sessionId: 'conv-1', locale: 'en' }

describe('localExecToolModule', () => {
  test('advertises local_exec to a client without local tools, such as iOS', async () => {
    const module = await localExecToolModule(ctx)
    const names = module.definitions.map((definition) => (definition as { name: string }).name)

    const tools = [
      'local_upload',
      'local_download',
      'local_terminal',
      'local_exec',
      'vault_list',
      'vault_get',
    ]

    expect(names).toEqual(tools)
    expect(Object.keys(module.handlers(ctx))).toEqual(tools)
  })

  test('opens no Vault item on a selected computer that allows no commands', async () => {
    const module = await localExecToolModule(ctx)
    const result = await module.handlers(ctx).vault_get!({
      label: 'get',
      owner: 'alice',
      item: 'note',
      device: 'locked',
    })

    expect(result.structuredContent).toEqual({
      error: 'Select an available computer: mac (MacBook), box (Box). Pass device=<deviceId>.',
    })
  })

  test('offers selected devices that are available, and offline Boxes with a wake', async () => {
    const devices = await resolveAvailableLocalExecDevices({ ...ctx, localTools: false })

    expect(devices.map(({ deviceId, label }) => ({ deviceId, label }))).toEqual([
      { deviceId: 'mac', label: 'MacBook' },
      { deviceId: 'box', label: 'Box' },
    ])

    expect(devices.find((d) => d.deviceId === 'mac')?.wake).toBeUndefined()
    expect(typeof devices.find((d) => d.deviceId === 'box')?.wake).toBe('function')
  })
})

test('a shared turn resolves the owner selection instead of the teammate devices', async () => {
  credentialOptions({
    getAgentCredentialOptions: async (_teamId, userId) => {
      expect(userId).toBe('u1')

      return options
    },
  })
  credentialAccess({
    getAgentCredentialAccess: async (agent) => {
      expect(agent.userId).toBe('u1')
      expect(agent.sessionId).toBe('conv-1')

      return access
    },
  })
  const devices = await resolveAvailableLocalExecDevices({
    ...ctx,
    userId: 'teammate',
    conversationOwnerUserId: 'u1',
  })

  expect(devices.map((device) => device.deviceId)).toEqual(['mac', 'box'])
  expect(devices.find((device) => device.deviceId === 'box')?.wake).toBeFunction()
})

test('implicit wake of a paused team Box refuses without connecting when offers are off', async () => {
  const savedUrl = config.agent.publicBackendUrl
  const savedInstabox = config.box.instabox
  const connect = spyOn(Sandbox, 'connect').mockRejectedValue(new Error('unexpected connection'))

  config.agent.publicBackendUrl = 'https://api.example.test'
  config.box.instabox = null
  try {
    const devices = await resolveAvailableLocalExecDevices(ctx)
    const wake = devices.find((device) => device.deviceId === 'box')?.wake

    expect(wake).toBeFunction()
    await expect(wake!()).rejects.toMatchObject({ status: 503, code: 'box_unavailable' })
    expect(connect).not.toHaveBeenCalled()
  } finally {
    config.agent.publicBackendUrl = savedUrl
    config.box.instabox = savedInstabox
    connect.mockRestore()
  }
})

test('offers a terminal only on a computer whose runtime reports it can open one', async () => {
  const status = (localTerminal: boolean) => ({ agents: {}, localExec: true, localTerminal })

  await presence.claim('u1', 'mac', 'c1', { conn: 'c1', seenAt: 1, status: status(true) })
  await presence.claim('u1', 'box', 'c2', { conn: 'c2', seenAt: 1, status: status(false) })

  const terminals = await resolveAvailableLocalExecDevices(ctx, 'terminal')
  const devices = await resolveAvailableLocalExecDevices(ctx)

  expect(terminals.map((device) => device.deviceId)).toEqual(['mac'])
  expect(devices.map((device) => device.deviceId)).toEqual(['mac', 'box'])
})

test('listing the tools reads the selection and the computers once, not once per shell', async () => {
  const read = { access: 0, options: 0 }

  credentialAccess({
    getAgentCredentialAccess: () => {
      read.access += 1

      return Promise.resolve(access)
    },
  })
  credentialOptions({
    getAgentCredentialOptions: () => {
      read.options += 1

      return Promise.resolve(options)
    },
  })
  await localExecToolModule(ctx)
  expect(read).toEqual({ access: 1, options: 1 })
  // The next listing sees what changed since.
  await localExecToolModule(ctx)
  expect(read).toEqual({ access: 2, options: 2 })
})

test('a computer the Vault holds back is offered for no command and no terminal', async () => {
  const asked: string[][] = []

  await presence.claim('u1', 'mac', 'c1', {
    conn: 'c1',
    seenAt: 1,
    status: { agents: {}, localExec: true, localTerminal: true },
  })
  vault({
    reachableComputers: (turn, computers) => {
      expect(turn).toMatchObject(ctx)
      asked.push(computers.map(({ deviceId }) => deviceId))

      return Promise.resolve(computers.filter(({ deviceId }) => deviceId !== 'mac'))
    },
  })
  const devices = await resolveAvailableLocalExecDevices(ctx)
  const terminals = await resolveAvailableLocalExecDevices(ctx, 'terminal')

  expect(asked).toEqual([['mac', 'box'], ['mac']])
  expect(devices.map(({ deviceId }) => deviceId)).toEqual(['box'])
  expect(terminals).toEqual([])
})

test('stock without a shell or sandbox id is discoverable only for isolated commands when online and selected', async () => {
  const stock = {
    deviceId: 'stock',
    label: 'Stock',
    platform: 'linux',
    available: false,
    box: { ready: false },
  }
  const selection = (deviceIds: string[]) =>
    Promise.resolve([
      normalizeCredentialAccess({ ...access, deviceIds }),
      { ...options, devices: [stock] },
    ] as [ReturnType<typeof normalizeCredentialAccess>, AgentCredentialOptions])
  const isolated = () => resolveAvailableLocalExecDevices(ctx, 'exec', selection(['stock']), true)

  config.mexericaSandboxStockDevices.add('stock')
  try {
    expect(await isolated()).toEqual([])
    await presence.claim('u1', 'stock', 'c2', {
      conn: 'c2',
      seenAt: 1,
      status: { agents: {}, localExec: true },
    })
    const found = await isolated()

    expect(found.map((device) => device.deviceId)).toEqual(['stock'])
    expect(found[0]?.wake).toBeUndefined()
    expect(await resolveAvailableLocalExecDevices(ctx, 'exec', selection([]), true)).toEqual([])
    expect(await resolveAvailableLocalExecDevices(ctx, 'exec', selection(['stock']))).toEqual([])
    expect(
      await resolveAvailableLocalExecDevices(ctx, 'terminal', selection(['stock']), true),
    ).toEqual([])
    stockShell = true
    stock.available = true
    await presence.put('u1', 'stock', {
      conn: 'c2',
      seenAt: 1,
      status: { agents: {}, localExec: true, localTerminal: true },
    })
    expect((await isolated()).map((device) => device.deviceId)).toEqual(['stock'])
    expect(await resolveAvailableLocalExecDevices(ctx, 'exec', selection(['stock']))).toEqual([])
    expect(
      await resolveAvailableLocalExecDevices(ctx, 'terminal', selection(['stock']), true),
    ).toEqual([])
  } finally {
    stockShell = false
    config.mexericaSandboxStockDevices.delete('stock')
  }
  expect(await isolated()).toEqual([])
})
