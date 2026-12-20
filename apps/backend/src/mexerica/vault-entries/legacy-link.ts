// Where typed entries (MEP-561) meet the legacy vault in lib/vault.ts, kept apart so that file
// reaches them without a cycle: one limit for items and entries, and a device that leaves the
// vault leaves both.
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { forgetDeviceGrant } from '@/mexerica/mcp-assist/grants'

import type { ClientSession } from 'mongodb'

type EntryKeys = { userId: string; keys: { deviceId: string }[]; rekey?: boolean }

const entries = () => db().collection<EntryKeys>('mexerica_vault_entries')

export const countVaultHoldings = async (
  userId: string,
  legacy: { countDocuments: (filter: { userId: string }) => Promise<number> },
) => (await legacy.countDocuments({ userId })) + (await entries().countDocuments({ userId }))

/** Refuses a device leaving when some entry has no other device to open it (`others` stay). */
export async function refuseLastReader(
  userId: string,
  deviceId: string,
  others: string[],
  session?: ClientSession,
): Promise<void> {
  if (
    await entries().countDocuments(
      { userId, 'keys.deviceId': { $in: [deviceId], $nin: others } },
      { limit: 1, session },
    )
  )
    throw new AppError(
      409,
      'vault_last_device',
      'Keep a readable copy on another personal device before removing this device.',
    )
}

/**
 * Drops a leaving device's wraps. The entries it held are marked `rekey`: it had their keys, so
 * the next device that opens one seals it again under a new key (as the notes keyring rotates).
 */
export const dropEntryKeys = async (userId: string, deviceId: string, session?: ClientSession) => {
  await forgetDeviceGrant({ userId, deviceId }, session)

  return entries().updateMany(
    { userId, 'keys.deviceId': deviceId },
    { $pull: { keys: { deviceId } }, $set: { rekey: true } },
    { session },
  )
}
