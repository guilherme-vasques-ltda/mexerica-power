// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the Mexerica computer access field (MEP-393) adds one line */
import { ObjectId } from 'mongodb'

import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { releaseBoxKeys } from '@/mexerica/vault-readers'

import * as forgotten from './forgotten-devices'

import type { DeviceAgentRecords } from './agent-registry'
import type { RequestOrigin } from '@/lib/request-origin'
import type { PendingRevocation } from '@/mexerica/computer-access/revoking'
import type { ClientSession, Collection } from 'mongodb'

export { isActiveTeamMember } from './team-membership'

/**
 * A machine Nuphos created for this device; absent for a person's own computer. Its state is
 * never stored: instabox and presence know it. A `k8s` Box is the pod of a managed runtime,
 * which the team reaches through that runtime, so it is never listed as one of the team's Boxes.
 * A `stock` Box is a machine prepared ahead of time (mexerica/cloud-stock): no provider SDK
 * runs for it.
 */
export type AgentDeviceBox = {
  provider: 'instabox' | 'k8s' | 'stock'
  /** Made for the Agent alone: nobody opens its screen, terminal, files or commands. Never added later. */
  agentOnly?: true
  /** Set once the machine is ordered; a row without one is still being created. */
  sandboxId?: string
  /** The vCPUs it was ordered with; they count against the team's limit until the machine is listed. */
  vcpus?: number
  /** Asset scope; independent of the host's transport owner. */
  teamId: string
  /** The team's instabox account binding it lives on; absent is the deployment's account. */
  accountId?: string
  /** Its owner; the transport `userId` stays whoever's credential the machine holds. */
  createdBy?: string
  /** When an update last restarted its host; see box-updating. */
  updateStartedAt?: Date
  /** The OpenRouter key Nuphos gave its OpenCode, revoked with the Box; see box-openrouter. */
  openRouterKeyHash?: string
  /** Minutes without use before it pauses, 0 to keep it on; see mexerica/box-idle. */
  idleMinutes?: number
  /** When its manager was first told the rule is coming, for one made before the rule. */
  idleNoticeAt?: Date
  /** When someone was last seen on a port it serves, or a program working. */
  servedAt?: Date
  /** Since when its host is not connected while the machine runs, and when that was last read. */
  unseen?: { since: Date; checkedAt: Date }
  /** Since when it is being paused for lack of use; see mexerica/box-idle/pausing. */
  pausingAt?: Date
  retiredAt?: Date
}

export type DeviceGrant = {
  teamId: string
  everyone: boolean
  userIds: string[]
  managerIds: string[]
}

export type AgentDevice = DeviceAgentRecords & {
  userId: string
  deviceId: string
  label: string
  /** Remote settings as last reported; the computer keeps them. */
  autoInstall?: boolean
  computerAccess?: { screen?: boolean; apps?: boolean; terminal?: boolean } // MEP-393; absent = all off
  /** The Pi it runs is the one the app carries, not one the person installed. */
  carriedPi?: boolean
  memoryProtection?: { enabled: boolean; stopDocker: boolean }
  platform: string
  /** The machine's model as the OS names it, e.g. "MacBook Pro"; absent for a Box. */
  model?: string
  allowLocalExec: boolean
  box?: AgentDeviceBox
  driverMachine?: { teamId: string; provider: string; accountId: string; cloudMachineId: string }
  /** The work whose cloud computer this is, started when something is sent to it (cloud-work). */
  cloudWork?: { workId: string; teamId: string; agentOnly?: true; failedAt?: Date }
  /** Who besides its owner may use or manage it, one grant per team; see box-access. */
  access?: DeviceGrant[]
  /** Who lost use through sharing and is not yet confirmed cut off; see mexerica/computer-access. */
  revoking?: PendingRevocation[]
  /** sha256 of the credential a join token issued; absent for devices signed in as their owner. */
  credentialHash?: string
  credentialIssuedAt?: Date
  /**
   * When its host reported in: set on its first report of each connection and when its agent
   * list changes. Absent means it has never joined; a Box is still starting until then.
   */
  lastSeenAt?: Date
  lastSeen?: RequestOrigin
  /** Since when it has had an AI a person connected, kept after that AI is removed. */
  aiConnectedAt?: Date
  createdAt: Date
  updatedAt: Date
}

export type AgentDeviceRegistration = Pick<
  AgentDevice,
  'deviceId' | 'label' | 'platform' | 'model' | 'allowLocalExec'
>

export const agentDevices = (): Collection<AgentDevice> =>
  db().collection<AgentDevice>('agent_devices')

export async function setupAgentDeviceIndexes(): Promise<void> {
  await agentDevices().createIndex(
    { userId: 1, deviceId: 1 },
    { unique: true, name: 'agent_device_user_device_unique' },
  )
  await agentDevices().createIndex(
    { credentialHash: 1 },
    {
      unique: true,
      partialFilterExpression: { credentialHash: { $exists: true } },
      name: 'agent_device_credential_unique',
    },
  )
  await agentDevices().createIndex({ 'box.teamId': 1 }, { name: 'agent_device_box_team' })
}

/**
 * Registers the device, or refreshes what it reports about itself. The label is
 * written only for a new device: a person renames it through `renameAgentDevice`,
 * and the machine's own re-registration (every Desktop launch, every host start)
 * must not undo that.
 */
export async function upsertAgentDevice(
  userId: string,
  { label, ...device }: AgentDeviceRegistration,
): Promise<void> {
  const now = new Date()
  const inserted = { label, createdAt: now, ...(await forgotten.kept(userId, device.deviceId)) }

  await agentDevices().updateOne(
    { userId, deviceId: device.deviceId },
    { $set: { ...device, userId, updatedAt: now }, $setOnInsert: inserted },
    { upsert: true },
  )
  await forgotten.drop(userId, device.deviceId)
}

export async function renameAgentDevice(
  userId: string,
  deviceId: string,
  label: string,
): Promise<boolean> {
  const result = await agentDevices().updateOne(
    { userId, deviceId },
    { $set: { label, updatedAt: new Date() } },
  )

  return result.matchedCount === 1
}

/** A joined device is always new, so a join token can never take over an existing one. */
export async function insertJoinedAgentDevice(
  userId: string,
  device: AgentDeviceRegistration,
  credential: { credentialHash: string; credentialIssuedAt: Date },
): Promise<void> {
  const now = new Date()

  await agentDevices().insertOne({
    ...device,
    userId,
    ...credential,
    createdAt: now,
    updatedAt: now,
  })
}

/**
 * A Box's device row exists from the moment the machine is ordered, so the UI can show it.
 * Its creator owns it; `shared` is whom the route chose to let use it.
 */
export async function insertBoxAgentDevice(
  userId: string,
  device: AgentDeviceRegistration & { box: AgentDeviceBox },
  shared?: { everyone: boolean; userIds: string[] },
  requireActiveTeam = false,
  /** A transaction the caller already runs, for the row to commit or roll back with it. */
  session?: ClientSession,
): Promise<AgentDevice> {
  const now = new Date()
  const created: AgentDevice = {
    ...device,
    userId,
    box: { ...device.box, createdBy: userId },
    access: [
      {
        teamId: device.box.teamId,
        everyone: shared?.everyone ?? false,
        userIds: (shared?.userIds ?? []).filter((id) => id !== userId),
        managerIds: [],
      },
    ],
    createdAt: now,
    updatedAt: now,
  }

  if (requireActiveTeam) {
    await withTransaction(async (session) => {
      const team = await db()
        .collection('teams')
        .updateOne(
          { _id: new ObjectId(device.box.teamId), deletedAt: { $exists: false } },
          { $inc: { boxRegistrationRevision: 1 } },
          { session },
        )

      if (!team.matchedCount) throw new AppError(409, 'team_not_found', 'Team not found')
      await agentDevices().insertOne(created, { session })
    })
  } else await agentDevices().insertOne(created, { session })

  return created
}

/** The device a managed runtime's pod joins as: the team's, usable by all of it. */
export async function insertManagedRuntimeDevice(
  userId: string,
  device: { deviceId: string; label: string; teamId: string },
): Promise<AgentDevice> {
  const now = new Date()
  const created: AgentDevice = {
    deviceId: device.deviceId,
    label: device.label,
    platform: 'linux',
    allowLocalExec: false,
    userId,
    box: { provider: 'k8s', agentOnly: true, teamId: device.teamId, createdBy: userId },
    access: [{ teamId: device.teamId, everyone: true, userIds: [], managerIds: [] }],
    createdAt: now,
    updatedAt: now,
  }

  await agentDevices().insertOne(created)

  return created
}

/**
 * The join token made for a Box claims that Box's row, and nothing else: the row
 * must still have no credential, so a token can never take over a device in use.
 */
export async function claimBoxAgentDevice(
  userId: string,
  deviceId: string,
  platform: string,
  credentialHash: string,
): Promise<boolean> {
  const now = new Date()
  const result = await agentDevices().updateOne(
    { userId, deviceId, box: { $exists: true }, credentialHash: { $exists: false } },
    {
      $set: { platform, credentialHash, credentialIssuedAt: now, updatedAt: now },
    },
  )

  return result.matchedCount > 0
}

export async function findAgentDeviceByCredentialHash(
  credentialHash: string,
): Promise<AgentDevice | null> {
  return agentDevices().findOne({ credentialHash })
}

export async function revokeAgentDeviceCredential(
  userId: string,
  deviceId: string,
): Promise<boolean> {
  const result = await agentDevices().updateOne(
    { userId, deviceId, credentialHash: { $exists: true } },
    { $unset: { credentialHash: '' }, $set: { updatedAt: new Date() } },
  )

  return result.modifiedCount > 0
}

export async function getAgentDevice(
  userId: string,
  deviceId: string,
): Promise<AgentDevice | null> {
  return agentDevices().findOne({ userId, deviceId })
}

export async function listAgentDevicesForUser(userId: string): Promise<AgentDevice[]> {
  return agentDevices().find({ userId }).toArray()
}

export async function setAgentDeviceBoxSandbox(
  userId: string,
  deviceId: string,
  sandboxId: string,
): Promise<boolean> {
  const result = await agentDevices().updateOne(
    { userId, deviceId, box: { $exists: true } },
    { $set: { 'box.sandboxId': sandboxId, updatedAt: new Date() } },
  )

  return result.matchedCount > 0
}

/** vCPUs of the team's Boxes being ordered: no machine yet, made after `since` so still answerable. */
export async function teamOrderingVcpus(teamId: string, since: Date): Promise<number> {
  const rows = await agentDevices()
    .find(
      {
        'box.teamId': teamId,
        'box.provider': { $ne: 'k8s' },
        'box.sandboxId': { $exists: false },
        createdAt: { $gt: since },
      },
      { projection: { 'box.vcpus': 1 } },
    )
    .toArray()

  return rows.reduce((sum, row) => sum + (row.box?.vcpus ?? 0), 0)
}

export async function deleteAgentDevice(userId: string, deviceId: string): Promise<boolean> {
  const removed = await agentDevices().findOneAndDelete({ userId, deviceId })

  if (removed?.box || removed?.cloudWork || removed?.driverMachine)
    await releaseBoxKeys(userId, deviceId)

  return forgotten.keep(removed)
}

/** Never infer a legacy Box's team from its owner. */
export async function listTeamBoxes(teamId: string): Promise<AgentDevice[]> {
  return agentDevices()
    .find({ 'box.teamId': teamId, 'box.provider': { $ne: 'k8s' } })
    .toArray()
}

/** People's computers with a grant in this team; a Box is listed with the team's Boxes. */
export async function listDevicesGrantedInTeam(teamId: string): Promise<AgentDevice[]> {
  return agentDevices()
    .find({ 'access.teamId': teamId, box: { $exists: false } })
    .toArray()
}

/** A person's computer granted in this team by its id; ids are unique only per owner. */
export async function findGrantedDevices(teamId: string, deviceId: string): Promise<AgentDevice[]> {
  return agentDevices()
    .find({ deviceId, 'access.teamId': teamId, box: { $exists: false } })
    .toArray()
}
