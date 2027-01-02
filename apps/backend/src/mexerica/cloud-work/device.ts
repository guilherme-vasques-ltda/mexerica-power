// The computer a piece of work has in the cloud, which exists before its machine and outlives one
// that failed to start, so the conversation placed on it never loses its place.
import { createHash } from 'node:crypto'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { agentDevices } from '@/lib/agent/devices/store'

import { joinDriverMachine } from '../box-drivers/join'
import { mongoCloudMachineStore } from '../box-drivers/machines'

import { baseWork } from './base-work'

import type { CloudWorkOwner } from './computer'

const LABEL = 'Mexerica Cloud'

/** One per piece of work, the same whoever asks and however many times. */
export function cloudDeviceId({ workId, teamId, userId }: CloudWorkOwner): string {
  const hex = createHash('sha256')
    .update(['cloud-work', teamId, userId, workId].join('\0'))
    .digest('hex')

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-')
}

export function cloudWorkRuntime(owner: CloudWorkOwner): string {
  return localRuntimeId({ userId: owner.userId, deviceId: cloudDeviceId(owner), provider: 'pi' })
}

/** On the computer of this very Task, or on its person's base: its files are there, so it never moves
 * by itself. */
export const staysInCloud = (runtimeId: string, owner: CloudWorkOwner) =>
  [owner.workId, baseWork(owner.userId)].some(
    (workId) => runtimeId === cloudWorkRuntime({ ...owner, workId }),
  )

/** Registers it with the agent it will report, so it is offered while still offline. `made` when it
 * was not there. */
export async function plantNamed(
  owner: CloudWorkOwner,
  now: Date,
  label: string,
): Promise<{ deviceId: string; made: boolean }> {
  const { workId, teamId, userId } = owner
  const deviceId = cloudDeviceId(owner)

  const { upsertedCount } = await agentDevices().updateOne(
    { userId, deviceId },
    {
      $setOnInsert: {
        userId,
        deviceId,
        label,
        platform: 'linux',
        allowLocalExec: true,
        agents: [{ provider: 'pi', signedIn: false, neverSignedIn: true }],
        cloudWork: { workId, teamId },
        createdAt: now,
        updatedAt: now,
      },
    },
    { upsert: true },
  )

  return { deviceId, made: upsertedCount > 0 }
}

export const plantCloudDevice = async (owner: CloudWorkOwner, now: Date): Promise<string> =>
  (await plantNamed(owner, now, LABEL)).deviceId

/** For a new machine: no other one holds this computer's credential any more. */
export async function readyCloudDevice(owner: CloudWorkOwner, now: Date): Promise<void> {
  const deviceId = await plantCloudDevice(owner, now)

  await agentDevices().updateOne(
    { userId: owner.userId, deviceId },
    { $unset: { credentialHash: '', credentialIssuedAt: '' } },
  )
}

/** Gives the machine that joins its work's computer, once; null when it may not have it. */
export async function joinCloudMachine(
  cloudMachineId: string,
  userId: string,
  device: { platform: string; label?: string; joinTokenRef?: string },
  credential: { credentialHash: string; credentialIssuedAt: Date },
  machines = mongoCloudMachineStore(),
): Promise<string | null> {
  const machine = await machines.find(cloudMachineId)

  if (!machine || machine.userId !== userId) return null
  if (!machine.workId) return joinDriverMachine(machine, device, credential, machines)
  const { platform } = device
  const deviceId = cloudDeviceId({ workId: machine.workId, teamId: machine.teamId, userId })
  const { matchedCount } = await agentDevices().updateOne(
    { userId, deviceId, credentialHash: { $exists: false } },
    { $set: { platform, ...credential, updatedAt: new Date() } },
  )

  if (matchedCount === 0) return null
  // Linked last, so a machine never points at a computer it did not get. One being ended takes
  // none: its credential goes before it was handed out.
  if (await machines.setDevice(cloudMachineId, userId, deviceId)) return deviceId
  // Only its own: a newer machine may have joined meanwhile.
  await agentDevices().updateOne(
    { userId, deviceId, credentialHash: credential.credentialHash },
    { $unset: { credentialHash: '' } },
  )

  return null
}

/** Kept while the last start failed, so what waits is told instead of starting it again. */
export async function markCloudStart(owner: CloudWorkOwner, failedAt?: Date): Promise<void> {
  await agentDevices().updateOne(
    { userId: owner.userId, deviceId: cloudDeviceId(owner) },
    failedAt
      ? { $set: { 'cloudWork.failedAt': failedAt } }
      : { $unset: { 'cloudWork.failedAt': '' } },
  )
}

/** The one a machine never joined, which its end does not know of. */
export const removeCloudDevice = (owner: CloudWorkOwner) =>
  agentDevices().deleteOne({ userId: owner.userId, deviceId: cloudDeviceId(owner) })

/** A deleted team's that never got a machine; the others went with theirs. */
export const eraseTeamCloudDevices = (teamId: string) =>
  agentDevices().deleteMany({ 'cloudWork.teamId': teamId })
