// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A Box: a cloud machine Nuphos orders on instabox for a person, which joins as
// that person's device with a one-time token and then behaves like any other
// computer of theirs. The machine is on the deployment's instabox account or on one
// the team bound; it is created with `vault: false`, so none of the account's
// secrets reach it.
//
// The row stores only which machine it is. Its state comes from instabox and
// from the device's presence, so a machine that instabox paused on its own is
// seen, and woken, like one Nuphos paused.

import { InstaboxError, Sandbox } from '@insforge/instabox-sdk'

import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { protectBox } from '@/mexerica/vault-readers'
import {
  quiesceIsolatedBox,
  startIsolatedBox,
  withIsolatedBoxTransition,
} from '@/mexerica/engine/box-lifecycle'
import { keepBoxDeparture } from '@/mexerica/team-data/origin/box-departures'

import { boxConnection } from './box-instabox-account'
import {
  AGENT_COMMAND,
  QUICK_TIMEOUT_MS,
  boxesAvailable,
  boxesReachable,
  busy,
  downloadEnv,
  killBoxMachine,
  requireBackendUrl,
  requireBoxesAvailable,
  unavailable,
} from './box-instabox-client'
import { startBox } from './box-instabox-start'
import { boxUpdatingSince, clearBoxUpdateStarted } from './box-updating'
import { noteBoxUsage } from './box-usage-history'
import { deleteDeviceJoinTokens } from './join-tokens'
import { isDevicePresent, waitForPresence } from './presence'
import { getAgentDevice } from './store'

import type { createBox } from './box-instabox-create'
import type { BoxState } from './box-instabox-state'
import type { AgentDevice, AgentDeviceBox } from './store'
import type { BoxTransition } from '@/mexerica/engine/box-lifecycle'

export { boxBackendUrl, boxesAvailable, boxesReachable } from './box-instabox-client'
export { createBox } from './box-instabox-create'
export { boxPausedBy, boxState } from './box-instabox-state'
export type { BoxState } from './box-instabox-state'

/** What the device routes call on the Box provider. */
export type BoxProvider = {
  create: typeof createBox
  createIsolated?: typeof createBox
  pause: (userId: string, deviceId: string) => Promise<AgentDevice>
  resume: (userId: string, deviceId: string) => Promise<AgentDevice>
  /**
   * Kills the machine, then removes the computer; a machine still pausing throws and the
   * computer stays. False when the machine may still run at the provider.
   */
  delete: (userId: string, deviceId: string) => Promise<boolean>
  /** Starts the host again on a running machine whose host dropped; rate-limited. */
  heal: (userId: string, deviceId: string) => void
  /** Whether Boxes can be ordered here: a provider and a public URL for the machine to dial. */
  available: () => boolean
  /** Whether an existing Box can start again; it installs nothing, so no installer is needed. */
  reachable?: () => boolean
  state: (device: AgentDevice, online: boolean) => Promise<BoxState | 'gone'>
  /** Why instabox paused the machine on its own (`memory_pressure`, …); undefined if a person did. */
  pausedBy: (device: AgentDevice) => Promise<string | undefined>
}

/** How long a resume may take before the tunnel is back. */
const WAKE_TIMEOUT_MS = 60_000

type BoxDevice = AgentDevice & { box: AgentDeviceBox }

function requireBox(device: AgentDevice | null, deviceId: string): BoxDevice {
  if (!device?.box) throw new AppError(404, 'not_found', `No computer from Mexerica ${deviceId}`)

  return device as BoxDevice
}

function requireMachine(device: BoxDevice): string {
  if (!device.box.sandboxId)
    throw new AppError(409, 'box_state', 'The computer is still being created')

  return device.box.sandboxId
}

const lastHeal = new Map<string, number>()

/** A running machine whose host is not connected gets its host started again, at most once a minute. */
export function healBox(userId: string, deviceId: string): void {
  if (!boxesReachable()) return
  const now = Date.now()

  if (now - (lastHeal.get(deviceId) ?? 0) < 60_000) return
  lastHeal.set(deviceId, now)
  void resumeBox(userId, deviceId, AGENT_COMMAND, 'automatic').catch((error: unknown) => {
    if (error instanceof AppError && error.code === 'box_updating') return // starts on its own
    logError('agent.box.heal_failed', error, { user_id: userId, device_id: deviceId })
  })
}

export async function pauseBox(userId: string, deviceId: string): Promise<AgentDevice> {
  const device = requireBox(await getAgentDevice(userId, deviceId), deviceId)
  const sandboxId = requireMachine(device)
  const isolated = device.box.credentialScope === 'engine-restricted'

  const pause = async (lease?: BoxTransition) => {
    let pauseIssued = false

    try {
      await lease?.check()
      const sandbox = await Sandbox.connect(sandboxId, {
        ...(await boxConnection(device.box, QUICK_TIMEOUT_MS)),
        resume: false,
      })

      if (lease) {
        await lease.check()
        await quiesceIsolatedBox(device, sandbox)
        await lease.check()
      }
      pauseIssued = true
      await sandbox.pause()
    } catch (error) {
      // A pause that outlives the wait goes on: instabox finishes saving it on its own.
      if (!(
        (!isolated || pauseIssued) &&
        error instanceof InstaboxError &&
        error.code === 'operation_timeout'
      ))
        throw unavailable('Could not pause the computer', error)
    }
  }

  if (isolated) await withIsolatedBoxTransition(device, 'pause', pause)
  else await pause()
  await clearBoxUpdateStarted(userId, deviceId)

  return device
}

/**
 * Resumes the machine and makes sure the host runs: a machine resumed from a stop has lost
 * its processes. An update runs BOX_UPDATE_COMMAND, which restarts the host on the newest CLI.
 */
export async function resumeBox(
  userId: string,
  deviceId: string,
  command = AGENT_COMMAND,
  origin: 'requested' | 'automatic' = 'requested',
) {
  requireBoxesAvailable(command === AGENT_COMMAND ? boxesReachable() : boxesAvailable())
  const device = requireBox(await getAgentDevice(userId, deviceId), deviceId)
  const sandboxId = requireMachine(device)
  const isolated = device.box.credentialScope === 'engine-restricted'

  if (isolated && origin === 'automatic') return device
  if (isolated && command !== AGENT_COMMAND)
    throw new AppError(
      409,
      'box_maintenance_required',
      'This computer requires isolated maintenance',
    )
  // Starting the host mid-update would run the old CLI while the new one installs.
  if (command === AGENT_COMMAND && boxUpdatingSince(device))
    throw new AppError(409, 'box_updating', 'The computer is updating and starts again on its own.')
  const url = requireBackendUrl()

  const resume = async (lease?: BoxTransition) => {
    await lease?.check()
    // Resume, wake and heal all start a machine, so they count against the team's limit.
    const sandbox = await startBox(device.box, { sandboxId }, async () =>
      Sandbox.connect(sandboxId, {
        ...(await boxConnection(device.box, QUICK_TIMEOUT_MS)),
        resume: true,
      }),
    )

    if (lease) {
      await lease.check()
      await startIsolatedBox(device, sandbox, url, 'resume', lease)
    } else
      await sandbox.commands.run(command, {
        envs: { ...downloadEnv(), NUPHOS_API_URL: url },
        background: true,
      })
  }

  try {
    if (isolated) await withIsolatedBoxTransition(device, 'resume', resume)
    else await resume()
  } catch (error) {
    if (error instanceof AppError) throw error
    throw unavailable('Could not resume the computer', error)
  }

  return device
}

/** Runs a command on a Box that is running. A paused machine stays paused: the command fails. */
export async function runOnBox(
  userId: string,
  deviceId: string,
  command: string,
  envs: Record<string, string> = {},
): Promise<void> {
  const device = requireBox(await getAgentDevice(userId, deviceId), deviceId)

  if (device.box.credentialScope === 'engine-restricted')
    throw new AppError(403, 'forbidden', 'This operation is unavailable on an isolated computer')
  const sandboxId = requireMachine(device)

  try {
    const sandbox = await Sandbox.connect(sandboxId, {
      ...(await boxConnection(device.box, QUICK_TIMEOUT_MS)),
      resume: false,
    })

    await sandbox.commands.run(command, { envs, background: true })
  } catch (error) {
    throw unavailable('Could not run the command on the computer', error)
  }
}

/** Kills the Box's machine, throwing when instabox refuses, unlike destroyBox. */
export async function killBox(userId: string, deviceId: string): Promise<void> {
  const device = requireBox(await getAgentDevice(userId, deviceId), deviceId)

  await protectBox(userId, deviceId, undefined, device.box.credentialScope === 'engine-restricted')
  await killBoxMachine(
    await boxConnection(device.box, QUICK_TIMEOUT_MS),
    device.box.sandboxId,
    deviceId,
  )
}

/**
 * Deletes the machine and its disks; the caller then removes the device row. A row that
 * never got its machine id (the backend went away mid-create) may still own a
 * machine: it is found by the device id in its metadata. The Vault can refuse to detach
 * its last reader. A pause still under way keeps the computer for a retry; any other failed
 * kill is logged and the machine's reference is kept before the row can go.
 * False when the machine may still be running on the team's own instabox account.
 */
export async function destroyBox(userId: string, deviceId: string): Promise<boolean> {
  const device = requireBox(await getAgentDevice(userId, deviceId), deviceId)

  await protectBox(userId, deviceId, undefined, device.box.credentialScope === 'engine-restricted')
  try {
    const conn = await boxConnection(device.box, QUICK_TIMEOUT_MS)

    await killBoxMachine(conn, device.box.sandboxId, deviceId)
  } catch (error) {
    // A pause still under way keeps the computer, for a delete a minute later.
    if (busy(error)) throw unavailable('Could not delete the computer', error)
    await deleteDeviceJoinTokens(deviceId)
    logError('agent.box.kill_failed', error, {
      user_id: userId,
      device_id: deviceId,
      team_id: device.box.teamId,
      sandbox_id: device.box.sandboxId ?? null,
      instabox_account_id: device.box.accountId ?? null,
    })
    if (!(await keepBoxDeparture(device))) throw unavailable('Could not delete the computer', error)

    // Only a team's own account is the team's to clean up; the deployment's is Nuphos's, from the log.
    return !device.box.accountId
  }
  await deleteDeviceJoinTokens(deviceId)
  noteBoxUsage(device.box.teamId)

  return true
}

/**
 * An offline Box that a turn or a command needs is resumed first, and this waits
 * for its tunnel. True once the Box is present; false when it did not come back in
 * time. A Box still being created is not woken.
 */
export async function wakeBox(userId: string, deviceId: string): Promise<boolean> {
  if (await isDevicePresent(userId, deviceId)) return true
  const device = await getAgentDevice(userId, deviceId)

  if (!device?.box?.sandboxId || device.box.credentialScope === 'engine-restricted') return false
  requireBoxesAvailable(boxesReachable())
  if (!boxUpdatingSince(device)) await resumeBox(userId, deviceId, AGENT_COMMAND, 'automatic')

  return waitForPresence(userId, deviceId, WAKE_TIMEOUT_MS)
}
