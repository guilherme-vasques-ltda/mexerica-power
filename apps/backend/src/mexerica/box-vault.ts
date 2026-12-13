// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { retireBoxFromVault } from '@/lib/agent/devices/forgotten-devices'
import { devices, exclusive, removeVaultDevicesLocked } from '@/lib/vault'

import type { ClientSession } from 'mongodb'

export function detachBoxVaultDevice(
  userId: string,
  deviceId: string,
  session?: ClientSession,
): Promise<void> {
  const computer = { userId, deviceId }
  const link = { 'computer.userId': userId, 'computer.deviceId': deviceId }

  const detachAll = async () => {
    const owners = await devices().distinct(
      'userId',
      { ...link, userId: { $ne: userId } },
      { session },
    )
    const detach = async (owner: string, next: number) => {
      const linked = await devices()
        .find({ ...link, userId: owner }, { projection: { _id: 1 }, session })
        .toArray()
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
