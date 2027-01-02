// A provider account orders an independent computer. It never claims a work's permanent
// device, even if the same user owns both.
import { randomUUID } from 'node:crypto'

import {
  agentDevices,
  insertJoinedAgentDevice,
  isActiveTeamMember,
} from '@/lib/agent/devices/store'

import { BOX_DRIVERS } from './registry'

import type { CloudMachine, CloudMachineStore } from './machines'
import type { AgentDevice, AgentDeviceRegistration } from '@/lib/agent/devices/store'

type Credential = { credentialHash: string; credentialIssuedAt: Date }
type Registration = AgentDeviceRegistration & Required<Pick<AgentDevice, 'driverMachine'>>

const defaults = {
  enabled: (provider: string) => {
    const driver = BOX_DRIVERS.boxDriver(provider)

    return Boolean(driver?.account && !driver.serverOnly)
  },
  member: isActiveTeamMember,
  insert: (userId: string, device: Registration, credential: Credential) =>
    insertJoinedAgentDevice(userId, device, credential),
  remove: async (userId: string, deviceId: string, credentialHash: string) => {
    await agentDevices().deleteOne({ userId, deviceId, credentialHash })
  },
}

export async function joinDriverMachine(
  machine: CloudMachine,
  { platform, label, joinTokenRef }: { platform: string; label?: string; joinTokenRef?: string },
  credential: Credential,
  machines: Pick<CloudMachineStore, 'setDevice'>,
  deps = defaults,
): Promise<string | null> {
  const { _id, accountId, teamId, userId, provider } = machine

  if (
    !label ||
    !joinTokenRef ||
    joinTokenRef !== machine.joinTokenRef ||
    !machine.machineId ||
    machine.deviceId ||
    machine.workId ||
    machine.endingAt ||
    machine.sandboxTask ||
    !machine.expiresAt ||
    machine.expiresAt <= new Date() ||
    !accountId ||
    machine.createdBy !== userId ||
    !deps.enabled(provider) ||
    !(await deps.member(userId, teamId))
  )
    return null

  const deviceId = randomUUID()
  const device = {
    deviceId,
    label,
    platform,
    allowLocalExec: true,
    driverMachine: { teamId, provider, accountId, cloudMachineId: _id },
  }

  await deps.insert(userId, device, credential)
  let linked = false

  try {
    linked = await machines.setDevice(_id, userId, deviceId)

    return linked ? deviceId : null
  } finally {
    if (!linked) await deps.remove(userId, deviceId, credential.credentialHash)
  }
}
