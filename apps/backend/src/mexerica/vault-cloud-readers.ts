// Cloud computers that read a person's Vault for one piece of work. No app lists them or wraps for
// them again, so the Vault's own routes leave them out.
import { db } from '@/lib/db'

import type { VaultKey } from '@/lib/vault'

export async function cloudReaders(userId: string): Promise<Set<string>> {
  const docs = await db()
    .collection<{ _id: string }>('vault_devices')
    .find({ userId, cloud: true }, { projection: { _id: 1 } })
    .toArray()

  return new Set(docs.map((doc) => doc._id))
}

/** The same value shared otherwise stays open to a cloud computer at work; a new one does not. */
export async function cloudCopies(
  userId: string,
  current: { ciphertext: string; keys: VaultKey[] } | null,
  ciphertext: string,
): Promise<VaultKey[]> {
  if (current?.ciphertext !== ciphertext) return []
  const cloud = await cloudReaders(userId)

  return current.keys.filter((key) => cloud.has(key.deviceId))
}
