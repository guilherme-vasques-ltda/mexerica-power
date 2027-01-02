// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
/* eslint-disable max-lines -- confirmed revocation adds its lines */
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import { stockDenial } from '@/mexerica/cloud-binding/gate'
import { readOnce } from '@/mexerica/request-reads/reads'

import { teamGrant } from './access-audit'
import { tunnelBus } from './local-runtime/bus'
import { holderChannel, parseJson, revokeAckChannel } from './local-runtime/protocol'
import {
  findGrantedDevices,
  getAgentDevice,
  listAgentDevicesForUser,
  listDevicesGrantedInTeam,
  listTeamBoxes,
} from './store'

import type { HolderMessage, RevokeAck } from './local-runtime/protocol'
import type { AgentDevice } from './store'
import type { NuphosTeamRole } from '@/lib/identity/types'

/**
 * What a person may do with a computer: `use` runs its agents through Nuphos; `manage` also opens
 * a shell on it, signs its agents in and out, and chooses who uses it.
 */
export type DeviceAccessLevel = 'use' | 'manage' | 'owner'

const RANK: Record<DeviceAccessLevel, number> = { use: 0, manage: 1, owner: 2 }

/** Whether `access` allows what `needed` asks for. */
export function allows(access: DeviceAccessLevel | null, needed: DeviceAccessLevel): boolean {
  return access !== null && RANK[access] >= RANK[needed]
}

/** Who owns a computer: whoever made a cloud computer, or the person whose computer it is. */
export function deviceOwner(device: AgentDevice): string {
  return device.box?.createdBy ?? device.userId
}

/** Whether the computer is this person's and no grant lets anyone else use it. */
export const ownsAlone = (device: AgentDevice, userId: string): boolean =>
  deviceOwner(device) === userId &&
  !device.access?.some(
    ({ everyone, userIds, managerIds }) =>
      everyone || [...userIds, ...managerIds].some((id) => id !== userId),
  )

/** Who among these members can no longer use the computer under this team's new use list. */
export function losingUse(
  memberIds: string[],
  device: AgentDevice,
  teamId: string,
  use: { everyone: boolean; userIds: string[] },
  /** The team's managers after the change; its current ones when it leaves them as they are. */
  managers: string[] = teamGrant(device, teamId)?.managerIds ?? [],
): string[] {
  return use.everyone
    ? []
    : memberIds.filter(
        (id) => id !== deviceOwner(device) && !managers.includes(id) && !use.userIds.includes(id),
      )
}

/**
 * Who manages the computer in this team after a share request. Only its owner names managers,
 * from the team's other members, and a manager may repeat them but not change them. A request
 * that names none, from a release that knows only the use list, keeps the managers it still
 * lets use the computer when it comes from the owner, and all of them from a manager. `read` is
 * set when the result follows from the managers as read, so the write can check they still are.
 */
export function chosenManagers(
  device: AgentDevice,
  /** Who asks, in which team. */
  { userId, teamId }: { userId: string; teamId: string },
  memberIds: string[],
  { managerIds: requested }: { managerIds?: string[] },
  use: { everyone: boolean; userIds: string[] },
): { ids: string[]; read?: string[] } {
  const current = teamGrant(device, teamId)?.managerIds ?? []
  const owner = deviceOwner(device)

  if (requested === undefined) {
    const kept =
      userId !== owner || use.everyone ? current : current.filter((id) => use.userIds.includes(id))

    return { ids: kept, read: current }
  }
  const asked = [...new Set(requested.filter((id) => id !== owner))]
  const same = asked.length === current.length && asked.every((id) => current.includes(id))

  if (userId !== owner && !same)
    throw new AppError(403, 'owner_only', 'Only the owner of this computer chooses who manages it.')
  const managers = asked.filter((id) => memberIds.includes(id))

  return userId === owner ? { ids: managers } : { ids: managers, read: current }
}

/**
 * Managing a computer includes using it, so its managers stay in the use list too: a release
 * that knows only that list still lets them use it.
 */
export function withManagers(
  use: { everyone: boolean; userIds: string[] },
  managers: string[],
): { everyone: boolean; userIds: string[] } {
  return { everyone: use.everyone, userIds: [...new Set([...use.userIds, ...managers])] }
}

/** The requested access, keeping only the team's current members, each once. */
export function memberAccess(
  members: { id: string }[],
  next: { everyone: boolean; userIds: string[] },
): { everyone: boolean; userIds: string[] } {
  const memberIds = new Set(members.map((member) => member.id))

  return {
    everyone: next.everyone,
    userIds: [...new Set(next.userIds.filter((id) => memberIds.has(id)))],
  }
}
export type DeviceAccessDeps = {
  getDevice: typeof getAgentDevice
  listDevices: typeof listAgentDevicesForUser
  listBoxes: typeof listTeamBoxes
  listGranted: typeof listDevicesGrantedInTeam
  findGranted: typeof findGrantedDevices
  role: (actorId: string, teamId: string) => Promise<NuphosTeamRole | null>
}
export const deviceAccessDeps: DeviceAccessDeps = {
  getDevice: (owner, id) => getAgentDevice(owner, id),
  listDevices: (owner) => readOnce(`devices:own:${owner}`, () => listAgentDevicesForUser(owner)),
  listBoxes: (team) => readOnce(`devices:boxes:${team}`, () => listTeamBoxes(team)),
  listGranted: (team) => readOnce(`devices:granted:${team}`, () => listDevicesGrantedInTeam(team)),
  findGranted: (team, id) => findGrantedDevices(team, id),
  role: async (actorId, teamId) => (await getTeamMembership(actorId, teamId))?.role ?? null,
}

/** Mexerica: a cloud computer runs on its team's hours, so not even its owner takes it to another. Nobody
 * else uses it, whatever a grant says. */
export const inWorkTeam = ({ cloudWork, driverMachine }: AgentDevice, teamId: string) =>
  (!cloudWork || cloudWork.teamId === teamId) && (!driverMachine || driverMachine.teamId === teamId)

/**
 * The owner has every right; in the team asked about, a grant's managers manage and the
 * rest it names use. A cloud computer counts only in its own team. Team roles confer nothing.
 */
export function deviceAccess(
  device: AgentDevice,
  actorId: string,
  teamId: string | undefined,
): DeviceAccessLevel | null {
  if (device.box && (device.box.retiredAt || device.box.teamId !== teamId)) return null
  if (!teamId && device.driverMachine) return null
  if (teamId && !inWorkTeam(device, teamId)) return null
  if (deviceOwner(device) === actorId) return 'owner'
  if (device.cloudWork) return null
  const grant = teamId ? teamGrant(device, teamId) : undefined

  if (!grant) return null
  if (grant.managerIds.includes(actorId)) return 'manage'

  return grant.everyone || grant.userIds.includes(actorId) ? 'use' : null
}

/** Whether this person may currently open a stream on this computer in this team. */
export async function canOpenDevice(
  ownerUserId: string,
  deviceId: string,
  actorId: string,
  teamId: string,
  load: (userId: string, deviceId: string) => Promise<AgentDevice | null> = getAgentDevice,
): Promise<boolean> {
  if (!teamId) return false
  const device = await load(ownerUserId, deviceId)

  if (!device || !inWorkTeam(device, teamId)) return false
  // A stock computer opens only in its own team, even for its owner, and only while in use.
  if (device.box?.provider === 'stock' && device.box.teamId !== teamId) return false
  if (await stockDenial(device)) return false
  if (deviceOwner(device) === actorId) return true
  if (device.cloudWork) return false
  if (device.box) return deviceAccess(device, actorId, teamId) !== null
  const grant = teamGrant(device, teamId)

  if (!grant) return false
  if (grant.managerIds.includes(actorId)) return true

  return grant.everyone || grant.userIds.includes(actorId)
}

/** A teammate's computer counts only while its owner is still in the team. */
async function grantedInTeam(
  devices: AgentDevice[],
  actorId: string,
  teamId: string,
  deps: DeviceAccessDeps,
): Promise<AgentDevice[]> {
  const kept = await Promise.all(
    devices.map(async (device) =>
      device.userId !== actorId &&
      deviceAccess(device, actorId, teamId) &&
      (await deps.role(device.userId, teamId))
        ? device
        : null,
    ),
  )

  return kept.filter((device) => device !== null)
}

/** The person's own computers, then in this team its cloud computers and teammates' they may use. */
export async function listAccessibleDevices(
  actorId: string,
  teamId: string | undefined,
  deps: DeviceAccessDeps = deviceAccessDeps,
): Promise<AgentDevice[]> {
  const own = (await deps.listDevices(actorId)).filter((device) => !device.box)

  if (!teamId || !(await deps.role(actorId, teamId)))
    return own.filter((device) => !device.driverMachine)
  const boxes = (await deps.listBoxes(teamId)).filter((device) =>
    deviceAccess(device, actorId, teamId),
  )

  return [
    ...own.filter((device) => !device.driverMachine || device.driverMachine.teamId === teamId),
    ...boxes,
    ...(await grantedInTeam(await deps.listGranted(teamId), actorId, teamId, deps)),
  ]
}

/** Returns the persistent owner for transport; the caller must retain actorId for audit. */
export async function requireDeviceAccess(
  actorId: string,
  teamId: string | undefined,
  deviceId: string,
  level: DeviceAccessLevel,
  deps: DeviceAccessDeps = deviceAccessDeps,
): Promise<AgentDevice> {
  const own = await deps.getDevice(actorId, deviceId)

  // A Box lives in a team: asking for your own without saying which is a client bug.
  if (!teamId && (own?.box || own?.driverMachine))
    throw new AppError(400, 'team_required', 'Pass the teamId of the computer’s team')
  const member = teamId ? (await deps.role(actorId, teamId)) !== null : false
  // Query the requested team, never a global deviceId lookup or the owner's other teams.
  const candidates =
    own && !own.box && (!own.driverMachine || member)
      ? [own]
      : teamId && member
        ? [
            ...(await deps.listBoxes(teamId)).filter((box) => box.deviceId === deviceId),
            ...(await grantedInTeam(
              await deps.findGranted(teamId, deviceId),
              actorId,
              teamId,
              deps,
            )),
          ]
        : []
  const device = candidates.length === 1 ? candidates[0] : undefined

  if (!device || !allows(deviceAccess(device, actorId, teamId), level))
    throw new AppError(404, 'device_not_found', 'Device is not available')

  return device
}

/** Whoever owns a team's Box may delete it, and so may any administrator of the team. */
export async function requireBoxDeletion(
  actorId: string,
  teamId: string | undefined,
  deviceId: string,
  deps: DeviceAccessDeps = deviceAccessDeps,
): Promise<AgentDevice> {
  const asAdmin =
    teamId && (await deps.role(actorId, teamId)) === 'ADMINISTRATOR'
      ? (await deps.listBoxes(teamId)).find((box) => box.deviceId === deviceId)
      : undefined

  return asAdmin ?? requireDeviceAccess(actorId, teamId, deviceId, 'owner', deps)
}

const REVOKE_ACK_MS = 3_000

export const revocationUnconfirmed = () =>
  new AppError(
    503,
    'revocation_unconfirmed',
    'Could not confirm the revocation was delivered; try again',
  )

/**
 * Sends one revocation to the computer's holder; rejects unless it confirms none remain.
 * False when it was published and no holder was listening, as with a computer that is off.
 */
async function askHolder(
  device: AgentDevice,
  message: (ackId: string) => HolderMessage,
  bus: ReturnType<typeof tunnelBus>,
): Promise<boolean> {
  const ackId = randomUUID()
  const channel = holderChannel(device.userId, device.deviceId)
  // Subscribe before publishing, so the holder's ack cannot beat the listener.
  let notify: () => void = () => {}
  const heard = new Promise<void>((resolve) => {
    notify = resolve
  })
  let ack: RevokeAck | undefined
  const off = await bus.subscribe(revokeAckChannel(ackId), (raw) => {
    const parsed = parseJson<RevokeAck>(raw)

    if (parsed?.ackId === ackId) {
      ack = parsed
      notify()
    }
  })

  try {
    const delivered = await bus.publish(channel, JSON.stringify(message(ackId))).catch(() => {
      throw revocationUnconfirmed()
    })

    if (delivered === 0) return false
    let timer: ReturnType<typeof setTimeout> | undefined

    try {
      await Promise.race([
        heard,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(revocationUnconfirmed()), REVOKE_ACK_MS)
        }),
      ]).finally(() => clearTimeout(timer))
    } catch {
      throw revocationUnconfirmed()
    }
    if (!ack || ack.remaining > 0) throw revocationUnconfirmed()

    return true
  } finally {
    off()
  }
}

/** The same, where nobody listening is not a confirmation either. */
async function revokeAndConfirm(...ask: Parameters<typeof askHolder>): Promise<void> {
  if (!(await askHolder(...ask))) throw revocationUnconfirmed()
}

/** Closes what one person has open on this computer in this team; false when no holder listened. */
export const closeActorStreams = (
  device: AgentDevice,
  actorId: string,
  teamId: string,
  bus: ReturnType<typeof tunnelBus> = tunnelBus(),
): Promise<boolean> =>
  askHolder(device, (ackId) => ({ t: 'revoke-actor', actorId, teamId, ackId }), bus)

/**
 * Closes what these people have open on these Boxes (terminal, CUA, chat streams)
 * and nothing else: the host's tunnel and other viewers stay. Success means the holder
 * confirmed it closed them (or confirmed none remain, openings included); an unanswered
 * or refused revocation rejects, so no caller reports a removal it cannot confirm.
 */
export async function revokeBoxStreams(
  devices: AgentDevice[],
  actorIds: string[],
  /** Only streams opened in this team; the same person may use the computer in another. */
  teamId?: string,
  bus: ReturnType<typeof tunnelBus> = tunnelBus(),
): Promise<void> {
  await Promise.all(
    devices.flatMap((device) =>
      actorIds.map((actorId) =>
        revokeAndConfirm(
          device,
          (ackId) => ({ t: 'revoke-actor', actorId, ...(teamId ? { teamId } : {}), ackId }),
          bus,
        ),
      ),
    ),
  )
}

/** The same for the tools one person has open there; their conversations keep running. */
export async function revokeToolStreams(
  devices: AgentDevice[],
  actorId: string,
  teamId?: string,
  bus: ReturnType<typeof tunnelBus> = tunnelBus(),
): Promise<void> {
  await Promise.all(
    devices.map((device) =>
      revokeAndConfirm(
        device,
        (ackId) => ({
          t: 'revoke-actor',
          actorId,
          ...(teamId ? { teamId } : {}),
          ackId,
          keepChats: true,
        }),
        bus,
      ),
    ),
  )
}

/** Closes every stream this team has open on these computers, whoever opened it. */
export async function revokeTeamStreams(
  devices: AgentDevice[],
  teamId: string,
  bus: ReturnType<typeof tunnelBus> = tunnelBus(),
): Promise<void> {
  await Promise.all(
    devices.map((device) =>
      revokeAndConfirm(device, (ackId) => ({ t: 'revoke-team', teamId, ackId }), bus),
    ),
  )
}
