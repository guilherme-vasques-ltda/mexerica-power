// Standing agent access on a computer (MEP-393): whoever manages the computer
// turns it on or off, the switch lives on the computer, and the server notes
// what it now is so an offline computer's last value is what the list shows.
// Updated like automatic updates (computer-app-update.ts).
import { revokeBoxStreams, revokeToolStreams } from '@/lib/agent/devices/box-access'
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

/** One step of the emergency stop: its failure must not skip the ones after it. */
async function attempt<T>(step: () => Promise<T>, otherwise: T): Promise<T> {
  try {
    return await step()
  } catch {
    return otherwise
  }
}

/**
 * The emergency stop's cut (MEP-393): drops this conversation's one-off chat approvals on every
 * computer it used (a manager acting on a teammate's computer keeps nothing there) and every one on
 * the conversation owner's computers, then closes the tools this actor has open on them; the
 * connection their other conversations run through stays. A computer can
 * take seconds to answer, and the message queued behind the stopped turn does not wait for it: so
 * the approvals go first, and `approvalsEnded` is told once they are gone. Each step stands alone.
 * Best effort: the turn stop is what the person asked for, so a failure here is swallowed.
 */
export async function revokeStandingAccessForActor(
  ownerUserId: string,
  actorId: string,
  teamId: string | undefined,
  sessionId: string,
  approvalsEnded: () => void = () => {},
): Promise<void> {
  const [used, own] = await Promise.all([
    attempt(() => computerAccessGrantDevices(sessionId), []),
    attempt(() => agentDevices().find({ userId: ownerUserId }).toArray(), []),
  ])

  await Promise.all([
    attempt(() => revokeComputerAccessGrantsForSession(sessionId), undefined),
    ...own.map(({ deviceId }) => attempt(() => revokeComputerAccessGrants(deviceId), undefined)),
  ])
  approvalsEnded()
  const cut = (devices: AgentDevice[]) =>
    attempt(() => revokeToolStreams(devices, actorId, teamId), undefined)
  const others = used.filter((id) => !own.some(({ deviceId }) => deviceId === id))

  await Promise.all([
    cut(own),
    others.length > 0 &&
      attempt(async () => {
        await cut(
          await agentDevices()
            .find({ deviceId: { $in: others } })
            .toArray(),
        )
      }, undefined),
  ])
}
