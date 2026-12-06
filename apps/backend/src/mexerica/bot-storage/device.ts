// A bot's files on the computer its owner runs it on (MEP-180 S11): where they go, how they are
// reached and what an erasure does with them while that computer is off.
import { getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/access'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'

import { DeviceStorageProvider } from './providers/device'
import { storageFiles } from './store'

import type { DevicePlace, OpenDeviceStorage } from './providers/device'
import type { StorageLocation, StorageSpace } from './types'
import type { Filter } from 'mongodb'
import type { StorageFile } from './types'

export type DeviceDeps = {
  bot?: (
    sessionId: string,
  ) => Promise<{ teamId?: string; userId: string; runtimeId?: string; bot: boolean } | null>
  /** Whether the computer announced it keeps bots' files; an older one never does. */
  supports?: (userId: string, deviceId: string) => Promise<boolean>
  open?: OpenDeviceStorage
}

const liveBot: NonNullable<DeviceDeps['bot']> = async (sessionId) => {
  const found = await getConversationBySessionId(sessionId)

  return found && { ...found, bot: isBot(found) }
}

const liveSupports = async (userId: string, deviceId: string) =>
  (await runtimePresenceStore().get(userId, deviceId))?.status?.botStorageDevice === true

/** The tunnel's `storage` stream, as the computer's owner: it only ever reaches their own computer. */
export const openDeviceStorage: OpenDeviceStorage = (place) =>
  new DeviceRuntimeSocket(
    { ...place, actorId: place.userId, purpose: 'storage' },
    { bus: tunnelBus(), presence: runtimePresenceStore() },
  )

/**
 * The owner's computer, for a bot's private space only: the bot runs there, in this team, for the
 * person who pays for the space, and that computer said it keeps bots' files. Else null.
 */
export async function devicePlace(
  space: StorageSpace,
  deps: DeviceDeps = {},
): Promise<StorageLocation | null> {
  if (space.kind !== 'bot') return null
  const bot = await (deps.bot ?? liveBot)(space.ref)

  if (!bot?.bot || bot.teamId !== space.teamId || bot.userId !== space.payerUserId) return null
  const ref = bot.runtimeId ? parseLocalRuntimeId(bot.runtimeId) : undefined

  if (ref?.userId !== bot.userId) return null
  if (!(await (deps.supports ?? liveSupports)(ref.userId, ref.deviceId))) return null

  return { provider: 'device', teamId: space.teamId, userId: ref.userId, deviceId: ref.deviceId }
}

export function deviceProvider(place: DevicePlace, maxBytes: number, deps: DeviceDeps = {}) {
  return new DeviceStorageProvider(
    { teamId: place.teamId, userId: place.userId, deviceId: place.deviceId },
    deps.open ?? openDeviceStorage,
    maxBytes,
  )
}

/**
 * An erasure never waits on a computer that is off: each file on one is deleted there if it
 * answers, and its record goes either way, as with a person's own bucket. Returns how many stay
 * behind on a computer, for the receipt.
 */
export async function dropDeviceFiles(
  filter: Filter<StorageFile>,
  maxBytes: number,
  deps: DeviceDeps = {},
): Promise<number> {
  const files = await storageFiles()
    .find({ ...filter, 'location.provider': 'device' } as Filter<StorageFile>)
    .toArray()
  const off = new Set<string>()
  let kept = 0

  for (const file of files) {
    const place = file.location as DevicePlace
    const device = `${place.userId}/${place.deviceId}`

    if (off.has(device)) kept++
    else
      await deviceProvider(place, maxBytes, deps)
        .remove(file.objectKey)
        .catch(() => {
          off.add(device)
          kept++
        })
    await storageFiles().deleteOne({ _id: file._id })
  }

  return kept
}
