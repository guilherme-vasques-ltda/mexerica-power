// Desktop links one of the person's own Vault devices to the computer it runs on (MEP-539). With
// MEXERICA_VAULT_APPROVAL_V2 on, that link must never turn a computer that reads on the person's
// behalf into a device that approves, nor take the key such a computer holds: the computer named
// is one the person registered as their own, never a Box or one added with a join token.
import { agentDevices } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'

import { approvalEnabled, devices } from './approval'

const refused = () =>
  new AppError(409, 'vault_computer_link', 'Only your own computer can be linked to this device')

/** Throws unless `id` is a device of `userId` that may be linked to their computer `deviceId`. */
export async function assertLinkable(userId: string, id: string, deviceId: string) {
  const target = await devices().findOne({ _id: id, userId })

  if (!target) throw new AppError(404, 'not_found', 'Device not found')
  if (!approvalEnabled()) return
  if (target.computer && !target.desktop) throw refused()
  const computer = await agentDevices().findOne({ userId, deviceId })

  if (!computer || computer.box || computer.credentialHash) throw refused()
  // Its own key, added through the CLI on it: it stays the reader it is, never replaced here.
  if (await devices().findOne({ userId, computer: { userId, deviceId }, desktop: { $ne: true } }))
    throw new AppError(
      409,
      'vault_computer_has_key',
      'This computer already has its own Vault key, added through its CLI. To link this device instead, first share what only that key opens with another device, then remove that key from your Vault devices.',
    )
}
