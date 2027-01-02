// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { revokeToolStreams } from '@/lib/agent/devices/box-access'
import { createLocalTunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { attachRuntimeTunnel } from '@/lib/agent/devices/local-runtime/holder'
import { createMemoryPresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'

import { permitsManagedBrowserStream } from './policy'

import type { BackendFrame, TunnelPurpose } from '@/lib/agent/devices/local-runtime/protocol'
import type { AgentDevice } from '@/lib/agent/devices/store'

async function setup() {
  const owner = 'owner'
  const deviceId = 'computer'
  const team = 'first-team'
  const secondTeam = 'second-team'
  const allowed = new Set([owner, 'member'])
  const device: AgentDevice = {
    userId: owner,
    deviceId,
    box: { provider: 'stock', agentOnly: true, teamId: team },
    platform: 'linux',
    label: 'Fixture',
    allowLocalExec: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  }
  const bus = createLocalTunnelBus()
  const presence = createMemoryPresenceStore()
  const opened: BackendFrame[] = []
  const closed: BackendFrame[] = []
  const forwarded = Promise.withResolvers<Extract<BackendFrame, { t: 'data' }>>()
  const tunnel = await attachRuntimeTunnel(
    owner,
    deviceId,
    {
      close() {},
      send(frame) {
        if (frame.t === 'open') {
          opened.push(frame)
          tunnel.receive(JSON.stringify({ t: 'opened', s: frame.s }))
        }
        if (frame.t === 'data') forwarded.resolve(frame)
        if (frame.t === 'close') closed.push(frame)
      },
    },
    {
      bus,
      presence,
      isMember: async (actor, scope) =>
        (scope === team || scope === secondTeam) && allowed.has(actor),
      canOpen: async (_owner, _device, actor) => allowed.has(actor),
      permitsPurpose: (scope, purpose, internal) =>
        permitsManagedBrowserStream(device, scope, purpose, internal),
    },
  )

  tunnel.receive(
    JSON.stringify({
      t: 'status',
      status: {
        agents: {},
        managedBrowser: 'available',
        localExec: true,
        localTerminal: true,
        localCua: true,
        localBrowser: true,
        localBrowserView: true,
        localUpload: true,
        localDownload: true,
      },
    }),
  )

  const connect = (actorId: string, teamId: string, purpose: TunnelPurpose) =>
    new DeviceRuntimeSocket(
      { userId: owner, deviceId, actorId, teamId, purpose },
      { bus, presence },
    )

  return {
    owner,
    team,
    secondTeam,
    allowed,
    device,
    bus,
    tunnel,
    opened,
    closed,
    forwarded,
    connect,
  }
}

test('the live holder refuses ten human control requests even when the old host advertises them', async () => {
  const env = await setup()

  try {
    const cases = [
      [env.owner, env.team, 'terminal'],
      [env.owner, env.team, 'exec'],
      [env.owner, env.team, 'file'],
      [env.owner, env.team, 'browser'],
      [env.owner, env.team, 'browserView'],
      ['member', env.team, 'vnc'],
      ['member', env.team, 'cua'],
      ['member', env.team, 'upload'],
      ['member', env.team, 'download'],
      [env.owner, env.secondTeam, 'browser'],
    ] as const

    for (const [actor, team, purpose] of cases) {
      const socket = env.connect(actor, team, purpose)
      const denied = Promise.withResolvers<string | undefined>()

      socket.addEventListener('open', () => denied.reject(new Error('Unexpected open')))
      socket.addEventListener('close', ({ reason }) => denied.resolve(reason))
      await socket.connect()
      expect(await denied.promise).toBe('You are not in this team')
    }
    expect(env.opened).toEqual([])
  } finally {
    env.tunnel.closed()
  }
})

for (let round = 1; round <= 5; round++)
  test(`revocation closes a managed browser operation already in flight (${round})`, async () => {
    const env = await setup()
    const socket = env.connect(env.owner, env.team, 'managedBrowser')
    const closed = Promise.withResolvers<number | undefined>()
    const replies: unknown[] = []

    try {
      socket.addEventListener('open', () => socket.send(JSON.stringify({ action: 'look' })))
      socket.addEventListener('close', ({ code }) => closed.resolve(code))
      socket.addEventListener('message', ({ data }) => replies.push(data))
      await socket.connect()
      const frame = await env.forwarded.promise

      env.allowed.delete(env.owner)
      await revokeToolStreams([env.device], env.owner, env.team, env.bus)
      expect(await closed.promise).toBe(4003)
      expect(env.closed).toContainEqual({ t: 'close', s: frame.s })
      env.tunnel.receive(JSON.stringify({ t: 'data', s: frame.s, d: 'late fixture result' }))
      await Promise.resolve()
      expect(replies).toEqual([])
    } finally {
      socket.close()
      env.tunnel.closed()
    }
  })
