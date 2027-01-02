// An Agent on a cloud computer runs beside that computer's Vault key. So the copies wrapped for it
// leave the server only for an item a turn opened (vault_get), while that turn may still use it.
import { getAgentDevice } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { items as vaultItems } from '@/lib/vault'
import { getVaultItemForComputer } from '@/lib/vault-computer'

import { vaultOpenings } from './store'
import { stillMay } from './sweep'

import type { AgentDevice } from '@/lib/agent/devices/store'
import type { Computer } from '@/lib/vault'

type Device = Pick<AgentDevice, 'userId' | 'deviceId' | 'cloudWork'>

/** Word for word what an item never shared answers. */
const notShared = () =>
  new AppError(404, 'not_found', 'Item not found, or not shared with this computer')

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
  throw notShared()
}

/** As a person's app reads for their own computer, which one in the cloud is not. */
export async function ownComputerItem(owner: string, computer: Computer, name: string) {
  if ((await getAgentDevice(computer.userId, computer.deviceId))?.cloudWork) throw notShared()

  return getVaultItemForComputer(owner, computer, name)
}
