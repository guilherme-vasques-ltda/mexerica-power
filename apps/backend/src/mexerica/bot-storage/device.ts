// A bot's files on the computer its owner runs it on (MEP-180 S11): where they go, how they are
// reached and what an erasure does with them while that computer is off.
import { getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/access'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'

import { DeviceStorageProvider } from './providers/device'
import { storageFiles, storageSpaces } from './store'

import type { OpenDeviceStorage } from './providers/device'
import type { StorageLocation, StorageSpace } from './types'
import type { Filter } from 'mongodb'
import type { StorageFile } from './types'

type DeviceLocation = Extract<StorageLocation, { provider: 'device' }>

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
 * The computer the bot's owner runs it on, for a bot's private space only: the bot is in the
 * space's team, the person who owns it pays for the space, and the runtime is that person's.
 */
async function ownersComputer(space: StorageSpace, deps: DeviceDeps) {
  if (space.kind !== 'bot') return null
  const bot = await (deps.bot ?? liveBot)(space.ref)

  if (!bot?.bot || bot.teamId !== space.teamId || bot.userId !== space.payerUserId) return null
  const ref = bot.runtimeId ? parseLocalRuntimeId(bot.runtimeId) : undefined

  return ref?.userId === bot.userId ? ref : null
}

/** Where a new file of the space goes on that computer, if it said it keeps bots' files. */
export async function devicePlace(
  space: StorageSpace,
  deps: DeviceDeps = {},
): Promise<StorageLocation | null> {
  const ref = await ownersComputer(space, deps)

  if (!ref || !(await (deps.supports ?? liveSupports)(ref.userId, ref.deviceId))) return null

  return {
    provider: 'device',
    teamId: space.teamId,
    spaceId: space._id,
    userId: ref.userId,
    deviceId: ref.deviceId,
  }
}

/**
 * A file on a computer is reached only while the person whose computer it is still owns the bot
 * and pays for its space. After the bot changes hands, the bytes stay with that person, out of
 * everyone's reach; nothing is deleted or marked.
 */
async function stillTheirs(location: DeviceLocation, deps: DeviceDeps) {
  const space = await storageSpaces().findOne({ _id: location.spaceId })

  if (space?.teamId !== location.teamId || space.payerUserId !== location.userId) return false

  return (await ownersComputer(space, deps))?.userId === location.userId
}

export function deviceProvider(
  location: DeviceLocation,
  maxBytes: number,
  deps: DeviceDeps = {},
  // Only an erasure skips it: it deletes the erased team's or person's files on that same computer.
  guarded = true,
) {
  return new DeviceStorageProvider(
    { teamId: location.teamId, userId: location.userId, deviceId: location.deviceId },
    deps.open ?? openDeviceStorage,
    maxBytes,
    undefined,
    guarded ? () => stillTheirs(location, deps) : undefined,
  )
}

/** How many records an erasure takes at a time. */
const DROP_BATCH = 100

/**
 * An erasure never waits on a computer that is off: each file on one is deleted there if it
 * answers, and its record goes either way, as with a person's own bucket. Each batch is read once
 * and `before` hears of it before any of it goes; only that batch's records are then deleted, so a
 * record written meanwhile waits for the next batch and its own `before`. Returns how many stay
 * behind on a computer.
 */
export async function dropDeviceFiles(
  filter: Filter<StorageFile>,
  maxBytes: number,
  deps: DeviceDeps = {},
  before: (batch: StorageFile[]) => Promise<void> = async () => undefined,
): Promise<number> {
  const off = new Set<string>()
  let kept = 0

  for (;;) {
    const batch = await storageFiles()
      .find({ ...filter, 'location.provider': 'device' } as Filter<StorageFile>)
      .limit(DROP_BATCH)
      .toArray()

    if (batch.length === 0) return kept
    await before(batch)
    for (const file of batch) {
      const place = file.location as DeviceLocation
      const device = `${place.userId}/${place.deviceId}`

      if (off.has(device)) kept++
      else
        await deviceProvider(place, maxBytes, deps, false)
          .remove(file.objectKey)
          .catch(() => {
            off.add(device)
            kept++
          })
      await storageFiles().deleteOne({ _id: file._id })
    }
  }
}
