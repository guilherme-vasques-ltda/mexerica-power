// The end of a cloud machine's life: when it expires or is destroyed, the machine goes first, then the
// computer it joined as, with its credential, join tokens and shares, and last its record. Anything
// that fails before the provider confirms the machine gone keeps the rest, so it can be tried again.
import {
  AGENT_COMMAND,
  downloadEnv,
  requireBackendUrl,
} from '@/lib/agent/devices/box-instabox-client'
import { deleteDeviceJoinTokens } from '@/lib/agent/devices/join-tokens'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { holderChannel } from '@/lib/agent/devices/local-runtime/protocol'
import { forgetDeviceShares } from '@/lib/agent/devices/local-share-revoke'
import { deleteAgentDevice, revokeAgentDeviceCredential } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { protectBox } from '@/mexerica/vault-readers'

import { mongoCloudMachineStore } from './machines'
import { BOX_DRIVERS } from './registry'

import type { CloudMachine, CloudMachineStore } from './machines'
import type { BoxDriverRegistry } from './registry'
import type { BoxDriver, HostStart } from './types'

export type CloudMachineLifecycleDeps = {
  machines: CloudMachineStore
  drivers: BoxDriverRegistry
  /** Refuses while the person's vault can still be opened only on this computer. */
  protect: (userId: string, deviceId: string) => Promise<void>
  revokeCredential: (userId: string, deviceId: string) => Promise<boolean>
  disconnect: (userId: string, deviceId: string) => Promise<void>
  deleteJoinTokens: (deviceId: string) => Promise<void>
  forgetDeviceShares: (userId: string, deviceId: string) => Promise<void>
  deleteDevice: (userId: string, deviceId: string) => Promise<boolean>
  hostStart: () => HostStart
  log: (event: string, error: unknown, fields: Record<string, unknown>) => void
}

const SWEEP_BATCH = 50

function requireDriver(deps: CloudMachineLifecycleDeps, machine: CloudMachine): BoxDriver {
  const driver = deps.drivers.boxDriver(machine.provider)

  if (!driver)
    throw new AppError(503, 'box_unavailable', 'This computer cannot be managed on this server.')

  return driver
}

const ref = (machine: CloudMachine) => ({
  machineId: machine.machineId,
  ...(machine.accountId ? { accountId: machine.accountId } : {}),
})

async function removeComputer(deps: CloudMachineLifecycleDeps, userId: string, deviceId: string) {
  await Promise.all([
    deps.revokeCredential(userId, deviceId),
    deps.disconnect(userId, deviceId),
  ]).catch((error: unknown) => {
    deps.log('mexerica.cloud_machine.disconnect_failed', error, {
      user_id: userId,
      device_id: deviceId,
    })
  })
  await deps.deleteJoinTokens(deviceId)
  await deps.forgetDeviceShares(userId, deviceId)
  await deps.deleteDevice(userId, deviceId)
}

export async function endCloudMachine(
  deps: CloudMachineLifecycleDeps,
  machine: CloudMachine,
): Promise<void> {
  const driver = requireDriver(deps, machine)

  if (machine.deviceId) await deps.protect(machine.userId, machine.deviceId)
  if (!(await driver.destroy(ref(machine))))
    throw new AppError(
      503,
      'box_unavailable',
      'Could not delete the computer. Try again in a few minutes.',
    )
  if (machine.deviceId) await removeComputer(deps, machine.userId, machine.deviceId)
  await deps.machines.remove(machine._id)
}

/** Ends every machine past its expiry; one that fails is logged and tried again on the next sweep. */
export async function sweepExpiredCloudMachines(
  deps: CloudMachineLifecycleDeps,
  now: Date,
): Promise<number> {
  let ended = 0

  for (const machine of await deps.machines.listExpired(now, SWEEP_BATCH)) {
    try {
      await endCloudMachine(deps, machine)
      ended++
    } catch (error) {
      deps.log('mexerica.cloud_machine.end_failed', error, {
        team_id: machine.teamId,
        provider: machine.provider,
        cloud_machine_id: machine._id,
      })
    }
  }

  return ended
}

/** Starts the machine and its host again; an expired one is ended instead. */
export async function resumeCloudMachine(
  deps: CloudMachineLifecycleDeps,
  machine: CloudMachine,
  now: Date,
): Promise<void> {
  if (machine.expiresAt && machine.expiresAt <= now) {
    await endCloudMachine(deps, machine)
    throw new AppError(410, 'box_expired', 'This computer has expired.')
  }
  await requireDriver(deps, machine).resume(ref(machine), deps.hostStart())
}

/** The same start a resumed Box gets: the host, pointed at this server. */
const hostStart = (): HostStart => ({
  command: AGENT_COMMAND,
  envs: { ...downloadEnv(), NUPHOS_API_URL: requireBackendUrl() },
})

export function cloudMachineLifecycleDeps(): CloudMachineLifecycleDeps {
  return {
    machines: mongoCloudMachineStore(),
    drivers: BOX_DRIVERS,
    protect: (userId, deviceId) => protectBox(userId, deviceId),
    revokeCredential: revokeAgentDeviceCredential,
    disconnect: async (userId, deviceId) => {
      await tunnelBus().publish(holderChannel(userId, deviceId), JSON.stringify({ t: 'revoke' }))
    },
    deleteJoinTokens: deleteDeviceJoinTokens,
    forgetDeviceShares,
    deleteDevice: deleteAgentDevice,
    hostStart,
    log: logError,
  }
}
