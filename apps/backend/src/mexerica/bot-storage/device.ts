// A bot's files on the computer its owner runs it on (MEP-180 S11): where they go, how they are
// reached and what an erasure does with them while that computer is off.
import { getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/access'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'
import { listAgentDevicesForUser } from '@/lib/agent/devices/store'
import { getTeamMembership } from '@/lib/identity'

import { BotStorageError } from './errors'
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
  /** Whether a computer keeps documents too: on, on but too old for them, or off (MEP-427). */
  documents?: (userId: string, deviceId: string) => Promise<HostState>
  /** The computers a person signed in, with the name they gave each. */
  devices?: (userId: string) => Promise<{ id: string; label: string }[]>
  /** Whether a person is still in the team. */
  member?: (userId: string, teamId: string) => Promise<boolean>
}

export type HostState = 'ready' | 'outdated' | 'off'
export type DocumentHostView = { id: string; label: string; state: HostState }

const liveBot: NonNullable<DeviceDeps['bot']> = async (sessionId) => {
  const found = await getConversationBySessionId(sessionId)

  return found && { ...found, bot: isBot(found) }
}

const liveSupports = async (userId: string, deviceId: string) =>
  (await runtimePresenceStore().get(userId, deviceId))?.status?.botStorageDevice === true

const liveDocuments = async (userId: string, deviceId: string): Promise<HostState> => {
  const status = (await runtimePresenceStore().get(userId, deviceId))?.status

  if (status?.botStorageDocuments === true) return 'ready'

  return status?.botStorageDevice === true ? 'outdated' : 'off'
}

export const liveMember = async (userId: string, teamId: string) =>
  Boolean(await getTeamMembership(userId, teamId))

// A Box is never a person's own computer: it can be shared with other people and teams.
const liveDevices = async (userId: string) =>
  (await listAgentDevicesForUser(userId))
    .filter((device) => !device.box)
    .map((device) => ({
      id: device.deviceId,
      label: device.label,
    }))

/** A person's own computers and whether each keeps documents now (MEP-427). */
export async function documentHosts(
  userId: string,
  deps: DeviceDeps = {},
): Promise<DocumentHostView[]> {
  const state = deps.documents ?? liveDocuments
  const devices = await (deps.devices ?? liveDevices)(userId)

  return Promise.all(
    devices.map(async ({ id, label }) => ({ id, label, state: await state(userId, id) })),
  )
}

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
  return space.kind === 'bot' ? botsComputer(space, space.ref, deps) : null
}

async function botsComputer(space: StorageSpace, botSessionId: string, deps: DeviceDeps) {
  const bot = await (deps.bot ?? liveBot)(botSessionId)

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

  if (space?.teamId !== location.teamId) return false
  // A document's revisions stay reachable on its payer's computer; the payer is the person whose
  // computer it is, so a document that changes hands leaves them out of everyone's reach.
  // Reads go on after the payer left: the group stays readable until its documents move. A move
  // still reaches the former payer's computer to copy and then delete the old copies.
  if (space.kind === 'document')
    return (
      space.payerUserId === location.userId || (space.formerPayers ?? []).includes(location.userId)
    )
  if (space.payerUserId !== location.userId) return false

  return (await ownersComputer(space, deps))?.userId === location.userId
}

const hostOffline = () =>
  new BotStorageError(503, 'drive_host_offline', 'The computer that keeps this document is off')

/**
 * The computer a document's new revision goes to (MEP-427), or null when its payer has none.
 * A bot's document goes to the computer the bot runs on. Any other goes where the payer's
 * documents in the team already are; a payer with no document on a computer yet gets the computer
 * they chose, or the one computer of theirs that keeps documents. Nothing is guessed: a computer that is off, or one too
 * old to keep documents, is an error, never a reason to pick another one.
 */
export async function documentHost(
  space: StorageSpace,
  hint: { bot?: string; host?: string },
  deps: DeviceDeps = {},
): Promise<StorageLocation | null> {
  const state = deps.documents ?? liveDocuments
  const at = (deviceId: string): StorageLocation => ({
    provider: 'device',
    teamId: space.teamId,
    spaceId: space._id,
    userId: space.payerUserId,
    deviceId,
  })
  const devices = await (deps.devices ?? liveDevices)(space.payerUserId)
  const chosen = async (deviceId: string) => {
    // Only one of the payer's own computers, whichever way it was found.
    const found = devices.some((device) => device.id === deviceId)
      ? await state(space.payerUserId, deviceId)
      : 'off'

    if (found === 'ready') return at(deviceId)
    if (found === 'outdated')
      throw new BotStorageError(
        503,
        'drive_host_outdated',
        'The computer that keeps documents needs an update',
      )
    throw hostOffline()
  }

  if (hint.bot) {
    const ref = await botsComputer(space, hint.bot, deps)

    return ref ? chosen(ref.deviceId) : null
  }
  const onComputer = {
    teamId: space.teamId,
    'origin.kind': 'document',
    'location.provider': 'device',
    'location.userId': space.payerUserId,
  } as Filter<StorageFile>
  const latest = (filter: Filter<StorageFile>) =>
    storageFiles().findOne(filter, { sort: { createdAt: -1 }, projection: { location: 1 } })
  // This document's computer first, then the one the payer's other documents in the team use.
  const kept = (await latest({ ...onComputer, spaceId: space._id })) ?? (await latest(onComputer))

  // A revision on a computer no longer on the list (an old Box, say) does not hold the choice.
  const keptOn = kept?.location.provider === 'device' ? kept.location.deviceId : undefined

  if (keptOn && devices.some((device) => device.id === keptOn)) return chosen(keptOn)
  if (hint.host) return chosen(hint.host)
  const states = await documentHosts(space.payerUserId, deps)
  const ready = states.filter((host) => host.state === 'ready')

  if (ready.length === 1) return at(ready[0]!.id)
  if (ready.length > 1)
    throw new BotStorageError(
      409,
      'drive_choose_host',
      'Choose which of your computers keeps your documents',
    )
  if (states.some((host) => host.state === 'outdated'))
    throw new BotStorageError(
      503,
      'drive_host_outdated',
      'The computer that keeps documents needs an update',
    )

  return states.length ? Promise.reject(hostOffline()) : null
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
