// The Vault password (MEP-1017): a Vault key, an X25519 pair made on a device, whose private half
// the server keeps only sealed under a key the person's password derives on their device
// (Argon2id). Every item key is also wrapped for its public half, so a new device that opens the
// seal with the password reads the Vault with no other device. The server never sees the
// password, the derived key or the Vault key's private half, so it still opens nothing.
import { db } from '@/lib/db'

import type { Collection } from 'mongodb'

export type KdfParams = {
  name: 'argon2id'
  memoryKiB: number
  iterations: number
  parallelism: number
}

/** A device's key, endorsed with the Vault key: devices that hold it trust the device on sight. */
export type Endorsement = { deviceId: string; mac: string }

export type VaultPasswordDoc = {
  _id: string
  userId: string
  version: 1
  /** What the person chose: their own password, or a key the app made for them. */
  kind: 'password' | 'generated'
  kdf: KdfParams
  salt: string
  /** The Vault key's public half, X25519, base64. */
  publicKey: string
  /** The Vault key's private half under AES-256-GCM: nonce, ciphertext and tag, base64. */
  sealed: string
  endorsements: Endorsement[]
  createdAt: Date
  updatedAt: Date
}

/** An item or entry key, wrapped for the Vault key at the revision it was read. */
export type RecoveryWrapDoc = {
  _id: string
  userId: string
  /** The Vault key it is wrapped for; a wrap for another key is never answered. */
  publicKey: string
  target: 'item' | 'entry'
  /** The item's name or the entry's id. */
  ref: string
  /** The item's updatedAt or the entry's revision, as the writer read it. */
  revision: string
  wrapped: string
  updatedAt: Date
}

export const passwords = (): Collection<VaultPasswordDoc> =>
  db().collection('mexerica_vault_passwords')
export const recoveryWraps = (): Collection<RecoveryWrapDoc> =>
  db().collection('mexerica_vault_recovery_wraps')

export async function setupVaultPasswordIndexes(): Promise<void> {
  await Promise.all([
    passwords().createIndex({ userId: 1 }, { unique: true }),
    recoveryWraps().createIndex({ userId: 1, target: 1, ref: 1 }, { unique: true }),
  ])
}

export function passwordView(doc: VaultPasswordDoc) {
  return {
    id: doc._id,
    version: doc.version,
    kind: doc.kind,
    kdf: doc.kdf,
    salt: doc.salt,
    publicKey: doc.publicKey,
    sealed: doc.sealed,
    endorsements: doc.endorsements,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  }
}

/** The current generation's only; an earlier one goes with `eraseVaultRestarts`. */
export async function eraseVaultPasswords(userId: string) {
  return passwords().deleteMany({ userId })
}

export async function eraseVaultRecoveryWraps(userId: string) {
  return recoveryWraps().deleteMany({ userId })
}
