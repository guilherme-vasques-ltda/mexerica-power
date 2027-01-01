// Desktop links one of the person's own Vault devices to the computer it runs on (MEP-539). The
// link never takes the key a computer reads with, nor lets a Box read with a personal key: that
// holds always. With MEXERICA_VAULT_APPROVAL_V2 on, the computer must also be one the person
// registered as their own, never one added with a join token, so the link never makes a device
// that approves out of one that reads on their behalf. Nothing is ever swapped for the person.
import { agentDevices } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { checkComputerLink } from '@/mexerica/vault-readers'

import { approvalEnabled, devices } from './approval'

/** A key a computer reads with: linked to that computer, and not by Desktop. */
export const readsFor = (computer?: { userId: string; deviceId: string }) => ({
  ...(computer ? { computer } : { computer: { $exists: true } }),
  desktop: { $ne: true as const },
})

const refused = () =>
  new AppError(409, 'vault_computer_link', 'Only your own computer can be linked to this device')

/** Throws unless `id` is a device of `userId` that may be linked to their computer `deviceId`. */
export async function assertLinkable(userId: string, id: string, deviceId: string) {
  const computer = { userId, deviceId }

  if (!(await devices().findOne({ _id: id, userId })))
    throw new AppError(404, 'not_found', 'Device not found')
  await checkComputerLink(computer)
  if (await devices().findOne({ _id: id, userId, ...readsFor() })) throw refused()
  const registered = await agentDevices().findOne(computer)

  if (registered?.box || registered?.cloudWork) throw refused()
  if (approvalEnabled() && (!registered || registered.credentialHash)) throw refused()
  // Its own key, added through the CLI on it: it stays the reader it is, never replaced here.
  if (await devices().findOne({ userId, ...readsFor(computer) }))
    throw new AppError(
      409,
      'vault_computer_has_key',
      'This computer already has its own Vault key, added through its CLI. To link this device instead, first share what only that key opens with another device, then remove that key from your Vault devices.',
    )
}
