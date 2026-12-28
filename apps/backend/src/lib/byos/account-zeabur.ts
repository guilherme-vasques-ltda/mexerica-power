import { decryptZeaburToken } from '@/lib/byos/secrets'
import { discoverZeaburIdentities } from '@/lib/byos/zeabur'
import { teamByosBindings } from '@/models'

import type { ZeaburProviderBinding } from '@/models'
import type { ObjectId } from 'mongodb'

export async function findZeaburProviderByZeaburId(
  teamId: ObjectId,
  zeaburId: string,
): Promise<ZeaburProviderBinding | null> {
  const doc = await teamByosBindings().findOne(
    { _id: teamId },
    { projection: { zeaburProviders: 1 } },
  )

  return (
    (doc?.zeaburProviders ?? []).find((binding) =>
      binding.identities?.some((identity) => identity.zeaburId === zeaburId),
    ) ?? null
  )
}

export async function listZeaburProviderBindings(
  teamId: ObjectId,
): Promise<ZeaburProviderBinding[]> {
  const doc = await teamByosBindings().findOne(
    { _id: teamId },
    { projection: { zeaburProviders: 1 } },
  )

  return doc?.zeaburProviders ?? []
}

const ZEABUR_IDENTITY_SYNC_INTERVAL_MS = 5 * 60 * 1000

export async function syncZeaburProviderBindings(
  teamId: ObjectId,
): Promise<ZeaburProviderBinding[]> {
  const bindings = await listZeaburProviderBindings(teamId)

  if (bindings.length === 0) return []

  const now = new Date()
  let changed = false
  const synced = await Promise.all(
    bindings.map(async (binding) => {
      if (
        binding.lastSyncedAt &&
        now.getTime() - binding.lastSyncedAt.getTime() < ZEABUR_IDENTITY_SYNC_INTERVAL_MS
      ) {
        return binding
      }
      let identities: ZeaburProviderBinding['identities']

      try {
        identities = await discoverZeaburIdentities(decryptZeaburToken(binding.encryptedToken))
      } catch {
        return binding
      }
      changed = true

      return { ...binding, identities, lastSyncedAt: now }
    }),
  )

  if (changed) {
    await teamByosBindings().updateOne(
      { _id: teamId },
      { $set: { zeaburProviders: synced, updatedAt: new Date() } },
    )
  }

  return synced
}
