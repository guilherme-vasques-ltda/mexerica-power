// A new device enrolls with the Vault password (MEP-1017): it opens the sealed Vault key on the
// device, then answers a challenge only that key answers, as a device proof does. The server
// learns that the caller holds the Vault key, never the key or the password. Answering enrolls the
// pending device, as an approval from another device would, and keeps its endorsement.
import { AppError } from '@/lib/errors'
import { exclusive } from '@/lib/vault'
import { devices } from '@/mexerica/vault-approval/approval'
import { issueChallenge, takeAnswered } from '@/mexerica/vault-approval/proof'

import { passwords } from './store'

import type { Endorsement } from './store'

/** The one who asks: a sign-in session, or the person's own CLI token. */
export type Asker = { userId: string; key: string }

const notSet = () => new AppError(404, 'vault_password_not_set', 'This Vault has no password yet')

async function pendingOf(asker: Asker, deviceId: string) {
  const device = await devices().findOne({ _id: deviceId, userId: asker.userId })

  if (!device) throw new AppError(404, 'not_found', 'Device not found')
  if (device.state !== 'pending')
    throw new AppError(409, 'vault_device_enrolled', 'Device is already enrolled')
  // A computer that reads for the person (a Box) never holds the Vault key, and a device another
  // session added is enrolled from that session only.
  if (device.computer || (device.sessionId && device.sessionId !== asker.key))
    throw new AppError(403, 'vault_password_device_not_yours', 'Join from the device itself')

  return device
}

/** A challenge to the Vault key, for a pending device of the person's. */
export async function challengeVaultKey(asker: Asker, deviceId: string) {
  await pendingOf(asker, deviceId)
  const password = await passwords().findOne({ userId: asker.userId })

  if (!password) throw notSet()

  return issueChallenge(password.publicKey, {
    userId: asker.userId,
    sessionId: asker.key,
    deviceId,
    purpose: 'vault-password',
  })
}

const failed = () =>
  new AppError(403, 'vault_password_proof_failed', 'This device could not join; try again')

/**
 * Enrolls the pending device the challenge named, once, while the Vault key it was made for is
 * still the Vault's, and keeps the device's endorsement.
 */
export function enrollWithVaultKey(
  asker: Asker,
  challengeId: string,
  answer: string,
  endorsement: string,
) {
  const { userId } = asker

  return exclusive(userId, async () => {
    const proof = await takeAnswered(
      { userId, sessionId: asker.key, purpose: 'vault-password' },
      challengeId,
      answer,
    )

    if (!proof) throw failed()
    const password = await passwords().findOne({ userId }, { projection: { publicKey: 1 } })

    if (!password || password.publicKey !== proof.vaultKey) throw failed()
    const device = await pendingOf(asker, proof.deviceId)
    const enrolledAt = new Date()
    const endorsed: Endorsement = { deviceId: device._id, mac: endorsement }

    await devices().updateOne(
      { _id: device._id, userId, state: 'pending' },
      { $set: { state: 'enrolled', enrolledAt } },
    )
    await passwords().updateOne(
      { _id: password._id, userId },
      { $pull: { endorsements: { deviceId: device._id } } },
    )
    await passwords().updateOne(
      { _id: password._id, userId },
      { $push: { endorsements: endorsed }, $set: { updatedAt: enrolledAt } },
    )

    return {
      device: {
        id: device._id,
        name: device.name,
        publicKey: device.publicKey,
        state: 'enrolled' as const,
        computer: false,
        createdAt: device.createdAt.toISOString(),
        enrolledAt: enrolledAt.toISOString(),
      },
    }
  })
}
