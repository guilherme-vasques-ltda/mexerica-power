// An Agent on a cloud computer runs beside that computer's Vault key. So the copies wrapped for it
// leave the server only for an item a turn opened (vault_get), while that turn may still use it.
import { AppError } from '@/lib/errors'
import { items as vaultItems } from '@/lib/vault'

import { vaultOpenings } from './store'
import { stillMay } from './sweep'

import type { AgentDevice } from '@/lib/agent/devices/store'

type Device = Pick<AgentDevice, 'userId' | 'deviceId' | 'cloudWork'>

export async function assertOpenOnCloud(device: Device, owner: string, name: string) {
  if (!device.cloudWork) return
  const { userId, deviceId } = device
  const item = await vaultItems().findOne({ userId: owner, name }, { projection: { _id: 1 } })
  const openings = item
    ? await vaultOpenings()
        .find({
          itemId: item._id,
          'computer.userId': userId,
          'computer.deviceId': deviceId,
          closing: { $ne: true },
        })
        .toArray()
    : []

  for (const opening of openings) if (await stillMay(opening)) return
  // Word for word what an item never shared answers.
  throw new AppError(404, 'not_found', 'Item not found, or not shared with this computer')
}
