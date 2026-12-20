// Before it sets the Vault password, endorses a device or wraps for the Vault key (MEP-1017), a
// device in the Vault ties the calling sign-in session to itself by answering a challenge with its
// own key: whatever the approval switch says, only a device in the Vault replaces what a new device
// joins with. The same proof as the approval's, kept for this purpose alone.
import { AppError } from '@/lib/errors'
import { devices, ownEnrolledDevice } from '@/mexerica/vault-approval/approval'
import { issueChallenge, takeAnswered } from '@/mexerica/vault-approval/proof'

const sessionRequired = () =>
  new AppError(403, 'vault_session_required', 'Sign in on this device to do this')

/** A challenge to one enrolled device of the person's own, for this sign-in session. */
export async function challengeHolder(
  userId: string,
  sessionId: string | undefined,
  deviceId: string,
) {
  if (!sessionId) throw sessionRequired()
  const device = await ownEnrolledDevice(userId, deviceId)

  if (!device) throw new AppError(404, 'not_found', 'Device not found')

  return issueChallenge(device.publicKey, { userId, sessionId, deviceId, purpose: 'vault-holder' })
}

/** Ties this session to the device whose key answered; once, while fresh, for this session only. */
export async function proveHolder(
  userId: string,
  sessionId: string | undefined,
  challengeId: string,
  answer: string,
) {
  if (!sessionId) throw sessionRequired()
  const proof = await takeAnswered(
    { userId, sessionId, purpose: 'vault-holder' },
    challengeId,
    answer,
  )

  if (!proof)
    throw new AppError(403, 'vault_proof_failed', 'This device could not be confirmed; try again')
  const device = await ownEnrolledDevice(userId, proof.deviceId)

  if (!device) throw new AppError(404, 'not_found', 'Device not found')
  await devices().updateOne({ _id: device._id, userId, state: 'enrolled' }, { $set: { sessionId } })

  return { deviceId: device._id }
}
