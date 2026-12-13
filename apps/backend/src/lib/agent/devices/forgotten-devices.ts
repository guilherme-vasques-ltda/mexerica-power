// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a person's computer that was forgotten keeps until it registers again: who signed its
// agents in, and the resets they still owe, so a sign-in that ended stays ended.
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { AgentDevice } from './store'
import type { ClientSession, Collection } from 'mongodb'

type ForgottenDevice = Pick<AgentDevice, 'userId' | 'deviceId' | 'signIns' | 'pendingResets'> & {
  vaultRetired?: true
}

const forgottenDevices = (): Collection<ForgottenDevice> =>
  db().collection<ForgottenDevice>('agent_devices_forgotten')

export async function setupForgottenDeviceIndexes(): Promise<void> {
  await forgottenDevices().createIndex(
    { userId: 1, deviceId: 1 },
    { unique: true, name: 'agent_device_forgotten_user_device_unique' },
  )
}

/** Keeps them for a computer just forgotten, if any; a Box's go with it. False with none. */
export async function keep(device: AgentDevice | null): Promise<boolean> {
  if (!device) return false
  const { userId, deviceId, box, signIns = [], pendingResets = [] } = device

  if (!box && (signIns.length || pendingResets.length))
    await forgottenDevices().updateOne(
      { userId, deviceId },
      { $set: { signIns, pendingResets } },
      { upsert: true },
    )

  return true
}

/** What a computer registering again kept when it was forgotten, if anything. */
export async function kept(userId: string, deviceId: string) {
  const found = await forgottenDevices().findOne(
    { userId, deviceId, vaultRetired: { $ne: true } },
    { projection: { _id: 0, signIns: 1, pendingResets: 1 } },
  )

  return found ?? {}
}

/** Once it registered again with them. */
export async function drop(userId: string, deviceId: string): Promise<void> {
  await forgottenDevices().deleteOne({ userId, deviceId, vaultRetired: { $ne: true } })
}

export async function retireBoxFromVault(
  { userId, deviceId }: Pick<AgentDevice, 'userId' | 'deviceId'>,
  session?: ClientSession,
) {
  await forgottenDevices().updateOne(
    { userId, deviceId },
    { $set: { vaultRetired: true } },
    { upsert: true, session },
  )
}

export async function refuseRetiredComputer({
  userId,
  deviceId,
}: Pick<AgentDevice, 'userId' | 'deviceId'>) {
  if (await forgottenDevices().findOne({ userId, deviceId, vaultRetired: true }))
    throw new AppError(409, 'vault_computer_retired', 'This computer was removed from the vault')
}
