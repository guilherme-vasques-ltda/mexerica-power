// Standing agent access on a computer (MEP-393): whoever manages the computer
// turns it on or off, the switch lives on the computer, and the server notes
// what it now is so an offline computer's last value is what the list shows.
// Updated like automatic updates (computer-app-update.ts).
import { revokeBoxStreams } from '@/lib/agent/devices/box-access'
import {
  COMPUTER_ACCESS_KINDS,
  computerAccessOf,
  requireComputerAccessManager,
  setComputerAccessField,
} from '@/lib/agent/devices/computer-access'
import {
  computerAccessGrantDevices,
  revokeComputerAccessGrants,
  revokeComputerAccessGrantsForSession,
} from '@/lib/agent/devices/computer-access-grants'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { agentDevices } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { setLocalComputerAccess } from '@/mexerica/computer-access/instances-access'

import type { DeviceAccessDeps } from '@/lib/agent/devices/box-access'
import type { ComputerAccess } from '@/lib/agent/devices/computer-access'
import type { AgentDevice } from '@/lib/agent/devices/store'

export type ComputerAccessControlDeps = {
  /** The device when the actor may manage its standing access; throws otherwise. */
  manage: (actorId: string, teamId: string | undefined, deviceId: string) => Promise<AgentDevice>
  online: (userId: string, deviceId: string) => Promise<boolean>
  set: typeof setLocalComputerAccess
  /** Notes the switches as the computer now has them, for its card while it is offline. */
  remember: (userId: string, deviceId: string, access: Partial<ComputerAccess>) => Promise<unknown>
  /** Closes what an actor has open on the device when an access just turned off. */
  revokeStreams: (devices: AgentDevice[], actorIds: string[], teamId?: string) => Promise<void>
  revokeGrants: (deviceId: string) => Promise<void>
}

const defaultDeps: ComputerAccessControlDeps = {
  manage: (actorId, teamId, deviceId) => requireComputerAccessManager(actorId, teamId, deviceId),
  online: async (userId, deviceId) =>
    Boolean((await runtimePresenceStore().get(userId, deviceId))?.status),
  set: setLocalComputerAccess,
  remember: (userId, deviceId, access) => setComputerAccessField(userId, deviceId, access),
  revokeStreams: revokeBoxStreams,
  revokeGrants: revokeComputerAccessGrants,
}

/**
 * Whoever manages a computer turns its standing agent access on or off. The
 * computer keeps the switches, so a request nobody is there to receive fails
 * instead of being queued; turning a kind off also closes what people have
 * open through it.
 */
export async function setComputerAccess(
  teamId: string,
  actorId: string,
  deviceId: string,
  access: Partial<ComputerAccess> & { paused?: boolean },
  deps: ComputerAccessControlDeps = defaultDeps,
): Promise<ComputerAccess> {
  const device = await deps.manage(actorId, teamId, deviceId)
  const ownerId = device.userId

  // Mexerica (MEP-1241): only the owner of their own computer resumes it from elsewhere.
  if (access.paused === false && (actorId !== ownerId || device.box))
    throw new AppError(403, 'owner_only', 'Only the owner of this computer can resume it.')
  // A pause (MEP-1077) stops every bot there, so it cuts like turning everything off.
  const paused = access.paused === true
  const turnedOff = COMPUTER_ACCESS_KINDS.filter(
    (kind) => (paused || access[kind] === false) && computerAccessOf(device)[kind],
  )

  if (!(await deps.online(ownerId, deviceId)))
    throw new AppError(
      409,
      'runtime_offline',
      'The computer is offline. Open Mexerica on it first.',
    )

  const now = await deps.set({ userId: ownerId, actorId, deviceId, teamId }, access)

  await deps.remember(ownerId, deviceId, now).catch(() => {})

  const explicitlyOff = COMPUTER_ACCESS_KINDS.filter((kind) => access[kind] === false)

  if (paused || explicitlyOff.length > 0)
    // A yes given on a chat card never stands once its kind is off, already-off included.
    await deps.revokeGrants(deviceId).catch(() => {})
  if (turnedOff.length > 0) {
    // Every manager's open streams go, not only the one who switched it off.
    const managers = [
      ...new Set([
        device.box?.createdBy ?? device.userId,
        ...((device.access ?? []).find((entry) => entry.teamId === teamId)?.managerIds ?? []),
      ]),
    ]

    await deps.revokeStreams([device], managers, teamId).catch(() => {})
  }

  return now
}

export type { DeviceAccessDeps }

/**
 * The emergency stop's cut (MEP-393): closes what this actor has open on the conversation
 * owner's computers and drops every one-off chat approval on them. Best effort: the turn
 * stop is what the person asked for, so a failure here is swallowed.
 */
export async function revokeStandingAccessForActor(
  ownerUserId: string,
  actorId: string,
  teamId: string | undefined,
  sessionId: string,
): Promise<void> {
  // This conversation's approvals go first, on every computer it used — a manager acting
  // on a teammate's computer keeps nothing here. Each step stands alone: a stream
  // failure must not skip the grant revocation.
  try {
    const used = await computerAccessGrantDevices(sessionId)
    const devices =
      used.length > 0
        ? await agentDevices()
            .find({ deviceId: { $in: used } })
            .toArray()
        : []

    if (devices.length > 0) await revokeBoxStreams(devices, [actorId], teamId).catch(() => {})
    await revokeComputerAccessGrantsForSession(sessionId)
  } catch {
    // Best effort, see above.
  }
  try {
    const devices = await agentDevices().find({ userId: ownerUserId }).toArray()

    if (devices.length > 0) await revokeBoxStreams(devices, [actorId], teamId).catch(() => {})
    for (const device of devices) await revokeComputerAccessGrants(device.deviceId)
  } catch {
    // See above.
  }
}
