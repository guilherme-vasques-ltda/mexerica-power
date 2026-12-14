// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { retireBoxFromVault } from '@/lib/agent/devices/forgotten-devices'
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { devices, enrolled, exclusive, items } from '@/lib/vault'

import * as approval from './vault-approval/approval'
import * as entries from './vault-entries/legacy-link'

import type { ClientSession } from 'mongodb'

export function detachBoxVaultDevice(
  userId: string,
  deviceId: string,
  session?: ClientSession,
): Promise<void> {
  if (!session) return withTransaction((tx) => detachBoxVaultDevice(userId, deviceId, tx))
  const computer = { userId, deviceId }
  const link = { 'computer.userId': userId, 'computer.deviceId': deviceId }

  const detachAll = async () => {
    const owners = await devices().distinct(
      'userId',
      { ...link, userId: { $ne: userId } },
      { session },
    )
    const detach = async (owner: string, next: number) => {
      const linked = await approval
        .devices()
        .find({ ...link, userId: owner }, { projection: { _id: 1, sessionId: 1 }, session })
        .toArray()

      if (approval.approvalEnabled() && linked.some((device) => device.sessionId))
        throw new AppError(409, 'vault_device_linked', 'Remove this device from your Vault first')
      const other = owners[next]

      await removeVaultDevicesLocked(
        owner,
        linked.map((device) => device._id),
        () =>
          other
            ? exclusive(other, () => detach(other, next + 1), session)
            : retireBoxFromVault(computer, session),
        session,
      )
    }

    await detach(userId, 0)
  }

  return exclusive(userId, detachAll, session)
}

async function removeVaultDevicesLocked(
  userId: string,
  ids: string[],
  beforeDrop: () => Promise<void>,
  session: ClientSession,
) {
  if (ids.length) await refuseLastReader(userId, ids, session)
  await beforeDrop()
  for (const deviceId of ids) {
    await items().updateMany(
      { userId, 'keys.deviceId': deviceId },
      { $pull: { keys: { deviceId } } },
      { session },
    )
    await entries.dropEntryKeys(userId, deviceId, session)
    await devices().deleteOne({ _id: deviceId, userId }, { session })
  }
}

async function refuseLastReader(userId: string, leaving: string[], session: ClientSession) {
  const readers = await enrolled(userId, session)
  const others = readers.map((doc) => doc._id).filter((id) => !leaving.includes(id))

  if (approval.approvalEnabled() && readers.length && !others.length)
    throw new AppError(
      409,
      'vault_last_enrolled',
      'This is the last device in your Vault; it stays',
    )

  if (
    await items().countDocuments(
      { userId, 'keys.deviceId': { $nin: others } },
      { limit: 1, session },
    )
  )
    throw new AppError(409, 'vault_last_device', 'Share or delete what only it can open')
  await entries.refuseLastReader(userId, others, session)
}
