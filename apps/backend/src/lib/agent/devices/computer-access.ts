// Per-computer standing access for what an agent may do on the owner's machine
// without asking each time: see the screen, operate apps, use a terminal.
// These switches are the owner's standing consent. They default off everywhere a
// computer recorded none, and only whoever manages the computer may change them.
import { AppError } from '@/lib/errors'

import { deviceAccessDeps, requireDeviceAccess } from './box-access'
import { requireShellAccess } from './manage-access'
import { agentDevices } from './store'

import type { DeviceAccessDeps } from './box-access'
import type { AgentDevice } from './store'

export type ComputerAccessKind = 'screen' | 'apps' | 'terminal'

export type ComputerAccess = Record<ComputerAccessKind, boolean>

export const COMPUTER_ACCESS_KINDS: ComputerAccessKind[] = ['screen', 'apps', 'terminal']

/** Standing access off until the people managing a computer turn a kind on. */
export const computerAccessOf = (device: Pick<AgentDevice, 'computerAccess'>): ComputerAccess => ({
  screen: device.computerAccess?.screen === true,
  apps: device.computerAccess?.apps === true,
  terminal: device.computerAccess?.terminal === true,
})

/**
 * Who may use standing access: the conversation's actor, granted by the
 * computer's own owner/managers. A shared conversation acting as its owner does
 * not inherit: a guest's turn must carry its own standing access.
 */
export function canUseComputerAccess(
  device: AgentDevice,
  actorId: string,
  teamId: string | undefined,
  kind: ComputerAccessKind,
): boolean {
  return computerAccessOf(device)[kind] && managesComputer(device, actorId, teamId)
}

/** The owner, or a manager named for this team: the only people who may grant access. */
export function managesComputer(
  device: AgentDevice,
  actorId: string,
  teamId: string | undefined,
): boolean {
  if (actorId === deviceOwnerId(device)) return true
  if (!teamId) return false
  const grant = (device.access ?? []).find((entry) => entry.teamId === teamId)

  return grant?.managerIds.includes(actorId) === true
}

function deviceOwnerId(device: AgentDevice): string {
  return device.box?.createdBy ?? device.userId
}

/** The device when the actor may manage its standing access; throws otherwise. */
export async function requireComputerAccessManager(
  actorId: string,
  teamId: string | undefined,
  deviceId: string,
  deps: DeviceAccessDeps = deviceAccessDeps,
): Promise<AgentDevice> {
  return requireDeviceAccess(actorId, teamId, deviceId, 'manage', deps)
}

export async function setComputerAccessField(
  userId: string,
  deviceId: string,
  access: Partial<ComputerAccess>,
  deps: {
    update: (userId: string, deviceId: string, access: Partial<ComputerAccess>) => Promise<unknown>
  } = {
    update: (ownerId, id, next) =>
      agentDevices().updateOne(
        { userId: ownerId, deviceId: id },
        {
          $set: {
            ...Object.fromEntries(
              Object.entries(next).map(([kind, on]) => [`computerAccess.${kind}`, on]),
            ),
            updatedAt: new Date(),
          },
        },
      ),
  },
): Promise<unknown> {
  return deps.update(userId, deviceId, access)
}

/** The shell-capable device when the actor may run commands on it now. */
export async function requireTerminalAccess(
  actorId: string,
  teamId: string | undefined,
  deviceId: string,
  deps: DeviceAccessDeps = deviceAccessDeps,
): Promise<AgentDevice> {
  const device = await requireShellAccess(actorId, teamId, deviceId, 'terminal', deps)

  if (!device.userId) throw new AppError(404, 'device_not_found', 'Device is not available')

  return device
}
