// The end of a cloud machine's life: when it expires or is destroyed, its record is marked ending
// first, so no computer joins through it any more, and read again, so a computer that joined in
// the meantime is seen. Then its join token goes, the machine, the computer it joined as with its
// credential and shares, and last the record. Anything that fails before the provider confirms the
// machine gone keeps the rest, marked, for the sweep to try again.
import { deleteDeviceJoinTokens } from '@/lib/agent/devices/join-tokens'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { holderChannel } from '@/lib/agent/devices/local-runtime/protocol'
import { forgetDeviceShares } from '@/lib/agent/devices/local-share-revoke'
import { downloadEnv, requireBackendUrl } from '@/lib/agent/devices/box-instabox-client'
import { deleteAgentDevice, revokeAgentDeviceCredential } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { protectBox, releaseBoxKeys } from '@/mexerica/vault-readers'

import { settleEndedMachine } from '../box-accounts/settle'
import { closeSpansOf } from '../cloud-work/spans'

import { hostStartFor } from './host-start'
import { revokeJoinToken } from './join-token-ref'
import { mongoCloudMachineStore } from './machines'
import { BOX_DRIVERS } from './registry'

import type { CloudMachine, CloudMachineStore } from './machines'
import type { BoxDriverRegistry } from './registry'
import type { BoxDriver, CloudMachineRef } from './types'

export type CloudMachineLifecycleDeps = {
  machines: CloudMachineStore
  drivers: BoxDriverRegistry
  /** Refuses while the person's vault can still be opened only on this computer. */
  protect: (userId: string, deviceId: string) => Promise<void>
  revokeCredential: (userId: string, deviceId: string) => Promise<boolean>
  disconnect: (userId: string, deviceId: string) => Promise<void>
  deleteJoinTokens: (deviceId: string) => Promise<void>
  revokeJoinToken: (ref: string) => Promise<void>
  forgetDeviceShares: (userId: string, deviceId: string) => Promise<void>
  deleteDevice: (userId: string, deviceId: string) => Promise<boolean>
  /** Takes back the vault keys the computer was given; deleting it does too. */
  releaseKeys: (userId: string, deviceId: string) => Promise<void>
  /** Keeps what the ending machine ran up today on its account, before its record goes. */
  settle: (machine: CloudMachine) => Promise<void>
  /** What the host needs in its environment, whatever the machine's platform. */
  hostEnv: () => Record<string, string>
  log: (event: string, error: unknown, fields: Record<string, unknown>) => void
}

const SWEEP_BATCH = 50

function requireDriver(deps: CloudMachineLifecycleDeps, machine: CloudMachine): BoxDriver {
  const driver = deps.drivers.boxDriver(machine.provider)

  if (!driver)
    throw new AppError(503, 'box_unavailable', 'This computer cannot be managed on this server.')

  return driver
}

export function ref({ machineId, accountId, teamId }: CloudMachine): CloudMachineRef {
  if (!machineId) throw new AppError(409, 'box_state', 'The computer is still being created')

  return { machineId, ...(accountId ? { accountId, teamId } : {}) }
}

/** The machine to remove: an order whose answer never came back is looked for by its own id. */
async function orderedMachine(
  driver: BoxDriver,
  machine: CloudMachine,
): Promise<CloudMachineRef | null> {
  if (machine.machineId) return ref(machine)
  if (machine.accountId && driver.recoverOrder) {
    const machineId = await driver.recoverOrder({
      teamId: machine.teamId,
      accountId: machine.accountId,
      requestId: machine._id,
    })

    if (!machineId && Date.now() - machine.createdAt.getTime() < 12 * 60_000)
      throw new AppError(503, 'box_unavailable', 'The provider order is still being reconciled.')

    return machineId ? ref({ ...machine, machineId }) : null
  }
  const found = (await driver.listOwn?.())?.find(({ requestId }) => requestId === machine._id)

  return found ? ref({ ...machine, machineId: found.machineId }) : null
}

async function disconnectComputer(
  deps: CloudMachineLifecycleDeps,
  userId: string,
  deviceId: string,
) {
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
}

async function removeComputer(deps: CloudMachineLifecycleDeps, userId: string, deviceId: string) {
  await disconnectComputer(deps, userId, deviceId)
  await deps.deleteDevice(userId, deviceId)
}

export async function endCloudMachine(
  deps: CloudMachineLifecycleDeps,
  read: CloudMachine,
): Promise<void> {
  const driver = requireDriver(deps, read)
  const machine = await deps.machines.markEnding(read._id, new Date())

  if (!machine) return
  if (machine.joinTokenRef) await deps.revokeJoinToken(machine.joinTokenRef)
  if (machine.deviceId) await deps.protect(machine.userId, machine.deviceId)
  const left = await orderedMachine(driver, machine)

  if (left && !(await driver.destroy(left)))
    throw new AppError(
      503,
      'box_unavailable',
      'Could not delete the computer. Try again in a few minutes.',
    )
  if (machine.deviceId && machine.delivered) {
    await disconnectComputer(deps, machine.userId, machine.deviceId)
    await deps.releaseKeys(machine.userId, machine.deviceId)
  } else if (machine.deviceId) await removeComputer(deps, machine.userId, machine.deviceId)
  await deps.settle(machine)
  await deps.machines.remove(machine._id)
}

/**
 * Called once a machine's computer joined. False when the machine is ending or gone: the computer
 * that joined is removed then, so a late join leaves no credential behind.
 */
export async function linkJoinedDevice(
  deps: CloudMachineLifecycleDeps,
  id: string,
  userId: string,
  deviceId: string,
): Promise<boolean> {
  if (await deps.machines.setDevice(id, userId, deviceId)) return true
  await removeComputer(deps, userId, deviceId)

  return false
}

/** Ends each machine, one failure not stopping the rest; the failures come back. */
export async function endCloudMachines(
  deps: CloudMachineLifecycleDeps,
  machines: CloudMachine[],
): Promise<unknown[]> {
  const failures: unknown[] = []

  for (const machine of machines) {
    try {
      await endCloudMachine(deps, machine)
    } catch (error) {
      failures.push(error)
      deps.log('mexerica.cloud_machine.end_failed', error, {
        team_id: machine.teamId,
        provider: machine.provider,
        cloud_machine_id: machine._id,
      })
    }
  }

  return failures
}

/**
 * Ends every expired machine and every one whose end failed before, page by page, so machines that
 * keep failing never hold back the ones after them.
 */
export async function sweepExpiredCloudMachines(
  deps: CloudMachineLifecycleDeps,
  now: Date,
  batch = SWEEP_BATCH,
): Promise<number> {
  let ended = 0
  let afterId: string | undefined

  for (;;) {
    const page = await deps.machines.listDue(now, batch, afterId)

    ended += page.length - (await endCloudMachines(deps, page)).length
    if (page.length < batch) return ended
    afterId = page.at(-1)?._id
  }
}

/** Starts the machine and its host again; an expired one is ended instead, an ending one refused. */
export async function resumeCloudMachine(
  deps: CloudMachineLifecycleDeps,
  machine: CloudMachine,
  now: Date,
): Promise<void> {
  if (machine.endingAt)
    throw new AppError(409, 'box_ending', 'This computer is being deleted and cannot start again.')
  if (machine.expiresAt && machine.expiresAt <= now) {
    await endCloudMachine(deps, machine)
    throw new AppError(410, 'box_expired', 'This computer has expired.')
  }
  const driver = requireDriver(deps, machine)

  if (!driver.resume)
    throw new AppError(409, 'box_action_unsupported', 'This computer cannot be started again.')
  const host = hostStartFor(driver, deps.hostEnv())

  if (machine.accountId && machine.expiresAt)
    await driver.resume(
      ref(machine),
      host,
      Math.ceil((machine.expiresAt.getTime() - now.getTime()) / 1000),
    )
  else await driver.resume(ref(machine), host)
}

/** The same environment a resumed Box's host gets: this server's URL and where the CLI comes from. */
const hostEnv = () => ({ ...downloadEnv(), NUPHOS_API_URL: requireBackendUrl() })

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
    revokeJoinToken,
    forgetDeviceShares,
    deleteDevice: deleteAgentDevice,
    releaseKeys: releaseBoxKeys,
    settle: async (machine) => {
      await settleEndedMachine()(machine)
      await closeSpansOf(machine._id, new Date())
    },
    hostEnv,
    log: logError,
  }
}
