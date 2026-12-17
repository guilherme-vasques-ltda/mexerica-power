// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, mock, test } from 'bun:test'
import { Hono } from 'hono'
import { websocket } from 'hono/bun'

import { config } from '@/config'
import { DEVICE_CREDENTIAL_PREFIX, hashDeviceSecret } from '@/lib/agent/devices/join-tokens'
import { localRuntimeId, localRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import {
  createMemoryPresenceStore,
  createRedisPresenceStore,
} from '@/lib/agent/devices/local-runtime/presence'
import { openLocalRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'
import {
  listOwnLocalRuntimes,
  resolveLocalRuntimeEndpoint,
} from '@/lib/claude-code-preview/local-runtime-catalog'
import { connectOpenAbAcpSocket } from '@/lib/claude-code-preview/openab-acp-connect'
import { errorHandler } from '@/lib/errors'
import { redisEnabled } from '@/lib/redis'
import { engineHostBearerHash } from '@/mexerica/engine/box-host-auth'
import {
  engineBoxPresence,
  engineBoxTransport,
  engineBoxTunnel,
  resolveEngineTransport,
} from '@/mexerica/engine/box-tunnel'
import { engineReport } from '@/mexerica/engine/report'
import { useEnabledEngine } from '@/mexerica/engine/test-enabled'

import { requireAuthOrDeviceCredential } from './router'
import { createDeviceRuntimeRoutes } from './routes-device-runtime'

import type { AgentAuthVariables } from './router'
import type { AgentDevice } from '@/lib/agent/devices/store'
import type { LocalRuntimeCatalogDeps } from '@/lib/claude-code-preview/local-runtime-catalog'

useEnabledEngine()

const identity = {
  computer: { userId: 'transport-owner', deviceId: 'box-device' },
  ownerId: 'owner',
  teamId: 'team',
  installationId: 'installation',
}
const authorization = `Bearer mxe_${'A'.repeat(43)}`
const worker = `${DEVICE_CREDENTIAL_PREFIX}synthetic`
const instanceId = 'engine-00000000-0000-4000-8000-000000000001'
const reported = {
  agents: {},
  mexericaEngine: {
    version: 1 as const,
    box: true as const,
    build: '1.0.0',
    profiles: [
      { instanceId, kind: 'managed' as const, label: 'Engine', model: 'test', ready: true },
    ],
  },
}

test('an isolated Box report cannot turn the server gate on', () => {
  expect(engineReport.safeParse(reported.mexericaEngine).success).toBe(true)
  config.mexericaEngineEnabled = false
  expect(engineReport.safeParse(reported.mexericaEngine).success).toBe(false)
})

function boxDevice(): AgentDevice {
  return {
    ...identity.computer,
    label: 'Test Box',
    platform: 'linux',
    createdAt: new Date(),
    updatedAt: new Date(),
    allowLocalExec: false,
    credentialIssuedAt: new Date(),
    credentialHash: hashDeviceSecret(worker),
    box: {
      provider: 'instabox',
      sandboxId: 'fake-machine',
      teamId: identity.teamId,
      createdBy: identity.ownerId,
      credentialScope: 'engine-restricted',
      engineHost: {
        ...identity,
        credentialHash: engineHostBearerHash(authorization)!,
        active: true,
      },
    },
  }
}

test('a Box host bearer admits only its own runtime-tunnel request', async () => {
  const authenticateHost = mock(() => Promise.resolve(identity))
  const app = new Hono<{ Variables: AgentAuthVariables }>()

  app.onError(errorHandler)
  app.use(
    '/agent/*',
    requireAuthOrDeviceCredential(
      { findDevice: () => Promise.resolve(null), getUser: () => Promise.resolve(null) },
      authenticateHost,
    ),
  )
  app.get('/agent/devices/:deviceId/runtime-tunnel', () => new Response(null, { status: 204 }))
  app.get('/agent/devices/:deviceId/runtime-activity', () => new Response(null, { status: 204 }))

  expect(
    (await app.request('/agent/devices/box-device/runtime-tunnel', { headers: { authorization } }))
      .status,
  ).toBe(204)
  expect(
    (await app.request('/agent/devices/other/runtime-tunnel', { headers: { authorization } }))
      .status,
  ).toBe(401)
  expect(
    (
      await app.request('/agent/devices/box-device/runtime-activity', {
        headers: { authorization },
      })
    ).status,
  ).toBe(401)
})

async function eventually(check: () => Promise<boolean>) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await Bun.sleep(10)
  }
  throw new Error('Expected the test tunnel to become ready')
}

function socketEvents(socket: ReturnType<typeof openLocalRuntimeSocket>) {
  return new Promise<'open' | 'close'>((resolve) => {
    socket.addEventListener('open', () => resolve('open'))
    socket.addEventListener('close', () => resolve('close'))
  })
}

test('one Box keeps worker and Engine sockets separate, including across installation changes', async () => {
  const device = boxDevice()
  const bus = createLocalTunnelBus()
  const presence = createMemoryPresenceStore()
  const enginePresence = createMemoryPresenceStore()
  const host = engineBoxTunnel(device)!
  const find = (userId: string, deviceId: string) =>
    Promise.resolve(userId === device.userId && deviceId === device.deviceId ? device : null)
  const member = (userId: string, teamId: string) =>
    Promise.resolve(userId === identity.ownerId && teamId === identity.teamId)
  const app = new Hono<{ Variables: AgentAuthVariables }>()

  app.onError(errorHandler)
  app.use(
    '/agent/*',
    requireAuthOrDeviceCredential(
      {
        findDevice: (hash) => Promise.resolve(hash === device.credentialHash ? device : null),
        getUser: () => Promise.resolve(null),
      },
      () => Promise.resolve(identity),
    ),
  )
  app.route(
    '/agent',
    createDeviceRuntimeRoutes({
      getAgentDevice: find,
      enginePresence,
      holder: { bus, presence, heartbeatMs: 20, isMember: member },
      listActivity: () => Promise.resolve({ entries: [], nextCursor: null }),
      conversationTitlesFor: () => Promise.resolve(new Map()),
      getTeamMembers: () => Promise.resolve([]),
    }),
  )
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    websocket,
    fetch: (req, bunServer) => app.fetch(req, { server: bunServer }),
  })
  const sockets: WebSocket[] = []
  const opens: Record<string, string[]> = { worker: [], host: [] }
  const openTunnel = (which: string, bearer: string) => {
    const raw = new WebSocket(
      `ws://127.0.0.1:${server.port}/agent/devices/${device.deviceId}/runtime-tunnel`,
      {
        headers: { Authorization: bearer },
      },
    )

    sockets.push(raw)
    raw.addEventListener('open', () => raw.send(JSON.stringify({ t: 'status', status: reported })))
    raw.addEventListener('message', ({ data }) => {
      const frame = JSON.parse(String(data)) as { t: string; s: string; provider: string }

      if (frame.t === 'ping') raw.send(JSON.stringify({ t: 'pong' }))
      if (frame.t === 'open') {
        opens[which]!.push(frame.provider)
        raw.send(JSON.stringify({ t: 'opened', s: frame.s }))
      }
    })
  }
  const resolveEngine = (target: Parameters<typeof resolveEngineTransport>[0]) =>
    resolveEngineTransport(target, {
      getAgentDevice: find,
      isActiveTeamMember: member,
      engineBoxTransport: (binding) => engineBoxTransport(binding, bus, enginePresence),
    })
  const agent = { ...identity.computer, provider: 'mexerica-engine' as const, instanceId }
  const workerUrl = localRuntimeUrl(
    { ...identity.computer, provider: 'opencode' },
    identity.teamId,
    identity.ownerId,
  )
  const engineUrl = localRuntimeUrl(
    agent,
    identity.teamId,
    identity.ownerId,
    identity.installationId,
  )
  const open = (url: string, protocols = ['acp.v1']) =>
    openLocalRuntimeSocket(url, protocols, {
      bus,
      presence,
      resolveEngine,
      closeRetryMs: 2,
    })

  try {
    openTunnel('worker', `Bearer ${worker}`)
    await eventually(async () => Boolean(await presence.get(device.userId, device.deviceId)))
    expect(
      (await presence.get(device.userId, device.deviceId))?.status?.mexericaEngine,
    ).toBeUndefined()
    expect(await socketEvents(open(engineUrl))).toBe('close')
    expect(opens.worker).toEqual([])
    openTunnel('host', authorization)
    await eventually(async () =>
      Boolean((await engineBoxPresence(host, enginePresence))?.status?.mexericaEngine),
    )
    const workerAcp = open(workerUrl)
    const [workerState, engineAcp] = await Promise.all([
      socketEvents(workerAcp),
      connectOpenAbAcpSocket({
        url: workerUrl,
        tunnelUrl: engineUrl,
        authKey: 'transport',
        socketFactory: open,
      }),
    ])

    expect(workerState).toBe('open')
    expect(opens).toEqual({ worker: ['opencode'], host: ['mexerica-engine'] })
    const wrong = localRuntimeUrl(agent, 'another-team', identity.ownerId, identity.installationId)
    const wrongActor = localRuntimeUrl(agent, identity.teamId, 'teammate', identity.installationId)

    expect(await socketEvents(open(wrong))).toBe('close')
    expect(await socketEvents(open(wrongActor))).toBe('close')
    expect(
      await socketEvents(open(localRuntimeUrl(agent, identity.teamId, identity.ownerId))),
    ).toBe('close')
    device.box!.engineHost!.installationId = 'new-installation'
    expect(await socketEvents(open(engineUrl))).toBe('close')
    expect(opens).toEqual({ worker: ['opencode'], host: ['mexerica-engine'] })
    workerAcp.close()
    engineAcp.socket.close()
  } finally {
    for (const socket of sockets) socket.close()
    void server.stop(true)
  }
})

test('catalog and ACP resolution use only a currently present host for its owner and team', async () => {
  const device = boxDevice()
  const runtimeId = localRuntimeId({
    ...identity.computer,
    provider: 'mexerica-engine',
    instanceId,
  })
  const online = { conn: 'host', seenAt: Date.now(), status: reported }
  let connected = false
  const deps: LocalRuntimeCatalogDeps = {
    access: {
      getDevice: () => Promise.resolve(device),
      listDevices: () => Promise.resolve([]),
      listBoxes: () => Promise.resolve([device]),
      listGranted: () => Promise.resolve([]),
      findGranted: () => Promise.resolve([]),
      role: () => Promise.resolve('ADMINISTRATOR'),
    },
    isMember: () => Promise.resolve(true),
    getPresence: () => Promise.resolve(online),
    getEnginePresence: () => Promise.resolve(connected ? online : null),
  }
  const list = (userId = identity.ownerId) => listOwnLocalRuntimes(identity.teamId, userId, deps)
  const resolve = () =>
    resolveLocalRuntimeEndpoint(identity.teamId, runtimeId, identity.ownerId, 'transport', deps)

  expect(await list()).toEqual([])
  await expect(resolve()).rejects.toThrow()
  connected = true
  expect(await list()).toMatchObject([
    {
      id: runtimeId,
      local: {
        ownerUserId: identity.ownerId,
        box: { mode: 'isolated-v1' },
        engine: { box: true },
        online: true,
      },
    },
  ])
  expect(JSON.stringify(await list())).not.toContain(device.box!.engineHost!.credentialHash)
  expect(await list('teammate')).toEqual([])
  expect(await resolve()).toMatchObject({
    tunnelUrl: expect.stringMatching(/^nuphos-engine-box:/u),
  })
  device.box!.engineHost!.active = false
  expect(await list()).toEqual([])
  await expect(resolve()).rejects.toThrow()
})

test.skipIf(!redisEnabled())(
  'Redis presence keeps worker and host apart even with matching internal ids',
  async () => {
    const host = engineBoxTunnel(boxDevice())!
    const ordinary = createRedisPresenceStore()
    const engine = createRedisPresenceStore('engine-box-presence')
    const { userId } = host.computer
    const engineConnection = { conn: 'engine', seenAt: Date.now(), status: reported }
    const workerConnection = { conn: 'worker', seenAt: Date.now() }

    try {
      await ordinary.claim(userId, host.key, workerConnection.conn, workerConnection)
      await engine.claim(userId, host.key, engineConnection.conn, engineConnection)
      expect(await ordinary.get(userId, host.key)).toEqual(workerConnection)
      expect(await engineBoxPresence(host, engine)).toEqual(engineConnection)
      await ordinary.clear(userId, host.key, workerConnection.conn)
      expect(await engineBoxPresence(host, engine)).toEqual(engineConnection)
    } finally {
      await ordinary.clear(userId, host.key, workerConnection.conn)
      await engine.clear(userId, host.key, engineConnection.conn)
    }
  },
)
