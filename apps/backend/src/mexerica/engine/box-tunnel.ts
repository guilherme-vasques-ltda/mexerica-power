// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { getAgentDevice, isActiveTeamMember } from '@/lib/agent/devices/store'

import { ENGINE } from './report'

import type { EngineHostIdentity } from './box-host-auth'
import type { TunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import type {
  LocalRuntimePresence,
  LocalRuntimePresenceStore,
} from '@/lib/agent/devices/local-runtime/presence'
import type { AgentDevice } from '@/lib/agent/devices/store'
import type { DeviceStreamTarget } from '@/lib/agent/devices/local-runtime/socket'

export type EngineBoxTunnel = EngineHostIdentity & { key: string }

export function engineBoxTunnel(device: AgentDevice | null): EngineBoxTunnel | undefined {
  const box = device?.box
  const host = box?.engineHost

  if (
    !device?.credentialHash ||
    !device.credentialIssuedAt ||
    box?.provider !== 'instabox' ||
    box.credentialScope !== 'engine-restricted' ||
    !box.sandboxId ||
    !box.teamId ||
    host?.active !== true ||
    !host.credentialHash ||
    typeof host.installationId !== 'string' ||
    !host.installationId.trim() ||
    host.installationId.length > 128 ||
    !host.ownerId ||
    host.ownerId !== box.createdBy
  )
    return undefined
  const { userId, deviceId } = device
  const { ownerId, installationId } = host
  const { teamId } = box
  const key = createHash('sha256')
    .update(
      JSON.stringify([
        userId,
        deviceId,
        ownerId,
        teamId,
        installationId,
        box.sandboxId,
        host.credentialHash,
      ]),
    )
    .digest('hex')

  return { computer: { userId, deviceId }, ownerId, teamId, installationId, key }
}

export function engineBoxReport(presence: LocalRuntimePresence | null) {
  const report = presence?.status?.mexericaEngine

  return report?.box && !report.vps ? report : undefined
}

export async function engineBoxPresence(
  host: EngineBoxTunnel,
  store = runtimePresenceStore('engine-box-presence'),
) {
  const presence = await store.get(host.computer.userId, host.key)

  return engineBoxReport(presence) ? presence : null
}

export function engineBoxTransport(
  host: EngineBoxTunnel,
  bus = tunnelBus(),
  store = runtimePresenceStore('engine-box-presence'),
): { bus: TunnelBus; presence: LocalRuntimePresenceStore } {
  const channelFor = (channel: string) => `agent:engine-box:${host.key}:${channel}`
  const owner = host.computer.userId

  return {
    bus: {
      publish: (channel, message) => bus.publish(channelFor(channel), message),
      subscribe: (channel, handler) => bus.subscribe(channelFor(channel), handler),
      ...(bus.reconnect ? { reconnect: () => bus.reconnect?.() } : {}),
    },
    presence: {
      get: () => store.get(owner, host.key),
      claim: (_user, _device, conn, presence) => store.claim(owner, host.key, conn, presence),
      put: (_user, _device, presence) => store.put(owner, host.key, presence),
      clear: (_user, _device, conn) => store.clear(owner, host.key, conn),
    },
  }
}

export function allowsBoxEngine(
  host: EngineBoxTunnel,
  target: { actorId: string; teamId: string; provider?: string; purpose: string },
) {
  return (
    target.provider === ENGINE &&
    (target.purpose === 'transport' || target.purpose === 'control') &&
    target.actorId === host.ownerId &&
    target.teamId === host.teamId
  )
}

export async function resolveEngineTransport(
  target: DeviceStreamTarget,
  deps = { getAgentDevice, isActiveTeamMember, engineBoxTransport },
) {
  const device = await deps.getAgentDevice(target.userId, target.deviceId)

  if (!device) return null
  if (!device.box) return target.engineInstallationId ? null : undefined
  const host = engineBoxTunnel(device)

  if (
    !host ||
    host.installationId !== target.engineInstallationId ||
    !allowsBoxEngine(host, target)
  )
    return null
  const transport = deps.engineBoxTransport(host)

  return {
    ...transport,
    actorId: host.ownerId,
    presence: {
      ...transport.presence,
      get: async (userId: string, deviceId: string) => {
        const current = await deps.getAgentDevice(userId, deviceId)

        return engineBoxTunnel(current)?.key === host.key &&
          (await deps.isActiveTeamMember(host.ownerId, host.teamId))
          ? transport.presence
              .get(userId, deviceId)
              .then((presence) => (engineBoxReport(presence) ? presence : null))
          : null
      },
    },
  }
}
