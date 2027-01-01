// Carries out confirmed Bot deletions (MEP-1606). There is no step to remember: each pass finds
// what is still there and removes it, so a server that stops half way is simply followed by
// another pass. The bytes are counted in the write that removes each file's record, once.
import { randomUUID } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'
import { onDevice } from '@/lib/agent/deliver-waiting-answers'
import { reclaimArchivedGeneration } from '@/lib/claude-code-preview/runtime-session-home'
import { logError, logEvent } from '@/lib/observability'

import { deviceProvider } from '../bot-storage/device'
import { BotStorageError } from '../bot-storage/errors'
import { storageDeletions, storageFiles, storageSpaces } from '../bot-storage/store'
import { deleteForever, trashFile } from '../bot-storage/trash'
import { endCloudWork } from '../cloud-work/computer'
import { cloudWorkDeps } from '../cloud-work/deps'
import { cloudDeviceId } from '../cloud-work/device'
import { documents } from '../drive/storage'
import { stopBotImages } from '../images/bot-gone'
import { eraseBotWhatsapp } from '../team-data/whatsapp-data'
import { whatsappNumberCollection } from '../whatsapp/numbers'

import { botDocuments, documentFiles } from './documents'
import { eraseRows, eraseTriggers, revokeAccess } from './rows'
import { botDeletions, ensureBotDeletionIndexes } from './store'

import type { BotStorageContext } from '../bot-storage/files'
import type { CloudWorkOwner } from '../cloud-work/computer'
import type { StorageFile, StorageSpace } from '../bot-storage/types'
import type { BotDeletion, BotDeletionHome, BotDeletionWait } from './store'
import type { ClientSession, Filter } from 'mongodb'

const LEASE_MS = 5 * 60_000
const RETRY_MS = 60_000

/** A turn already running somewhere may write once more; everything is erased again after this. */
export const RECHECK_MS = 60 * 60_000
const HOME_RETRY_MS = 24 * 60 * 60_000
const HOME_GIVE_UP_MS = 30 * 24 * 60 * 60_000

export type RunDeps = {
  context: BotStorageContext
  reclaimHome?: (teamId: string, home: BotDeletionHome) => Promise<boolean>
  stopImages?: (botId: string) => Promise<void>
  endCloudWork?: (owner: CloudWorkOwner) => Promise<void>
}

// An older computer app only clears the folder of a conversation it can still look up; it is asked
// again until it is updated.
const reclaim = async (teamId: string, home: BotDeletionHome) =>
  (await reclaimArchivedGeneration(
    teamId,
    { epoch: home.epoch, runtimeId: home.runtimeId, provider: home.provider },
    home.sessionId,
  )) === true

const endCloud = (owner: CloudWorkOwner) => endCloudWork(owner, cloudWorkDeps())

const clock = (deps: RunDeps) => (deps.context.now ?? (() => new Date()))()

/**
 * The Bot is gone, and the storage only opens a computer for a Bot that exists; its owner asked for
 * this, so files on that same person's computer are reached as an erasure reaches them.
 */
function contextFor(deps: RunDeps, { userId }: BotDeletion): BotStorageContext {
  const { context } = deps
  const { providers } = context

  return providers
    ? {
        ...context,
        providers: async (location) =>
          location.provider === 'device' && location.userId === userId
            ? deviceProvider(location, context.maxFileBytes, {}, false)
            : providers(location),
      }
    : context
}

const place = ({ location }: StorageFile) =>
  location.provider === 'device'
    ? `device:${location.deviceId}`
    : `${location.provider}:${'connectionId' in location ? (location.connectionId ?? '') : ''}`

async function eraseFiles(deps: RunDeps, deletion: BotDeletion, held: () => Promise<boolean>) {
  const ctx = contextFor(deps, deletion)
  const { teamId } = deletion
  const spaces = await storageSpaces().find({ teamId, kind: 'bot', ref: deletion._id }).toArray()
  const away = new Set<string>()
  let waiting: BotDeletionWait | undefined
  const count = async (file: StorageFile, session: ClientSession) => {
    await botDeletions().updateOne(
      { _id: deletion._id },
      { $inc: { freedFiles: 1, freedBytes: file.state === 'ready' ? file.size : 0 } },
      { session },
    )
  }

  // Whether this pass may go on; what could not go now is told in `waiting`.
  const take = async (filter: Filter<StorageFile>) => {
    for (const file of await storageFiles().find(filter).toArray()) {
      if (away.has(place(file))) continue
      if (!(await held())) return false
      try {
        await deleteForever(ctx, await trashFile(ctx, file), count)
      } catch (error) {
        // An upload settling or a deletion under way elsewhere clears by itself.
        if (error instanceof BotStorageError && error.code === 'storage_being_deleted') {
          waiting ??= 'retry'
          continue
        }
        // The place does not answer: its other files wait too, and the rest go on.
        away.add(place(file))
        waiting = file.location.provider === 'device' ? 'computer' : 'storage'
      }
    }

    return true
  }
  const drop = async (space: StorageSpace) => {
    // Read before looking for files: one placed meanwhile bumps the revision, and the space stays.
    const { revision } = (await storageSpaces().findOne({ _id: space._id })) ?? {}

    if (await storageFiles().findOne({ spaceId: space._id }, { projection: { _id: 1 } })) {
      waiting ??= 'retry'

      return
    }
    await storageDeletions().deleteMany({ spaceId: space._id })
    const { deletedCount } = await storageSpaces().deleteOne({
      _id: space._id,
      revision: revision ?? (null as never),
    })

    if (!deletedCount) waiting ??= 'retry'
  }

  for (const space of spaces) {
    if (!(await take({ spaceId: space._id }))) return 'retry'
    await drop(space)
  }
  // No save already under way lands on a document that is going.
  await documents().updateMany(botDocuments(deletion), {
    $set: { archived: true },
    $inc: { sequence: 1 },
  })
  for (const doc of await documents().find(botDocuments(deletion)).toArray()) {
    const files = documentFiles(teamId, [doc._id])

    if (!(await take(files))) return 'retry'
    // The document is what finds its files again, so it goes last.
    if (await storageFiles().findOne(files, { projection: { _id: 1 } })) {
      waiting ??= 'retry'
      continue
    }
    for (const space of await storageSpaces()
      .find({ teamId, kind: 'document', ref: doc._id })
      .toArray())
      await drop(space)
    await documents().deleteOne({ _id: doc._id })
  }

  return waiting
}

/** The number leaves WhatsApp by its own service, which notices the Bot is gone. */
async function eraseWhatsapp({ _id }: BotDeletion): Promise<BotDeletionWait | undefined> {
  if (await whatsappNumberCollection().findOne({ _id, retired: { $ne: true } })) return 'whatsapp'

  return (await eraseBotWhatsapp(_id)) ? 'retry' : undefined
}

/**
 * Its cloud computers and their disks go too: with the conversations gone nobody would use them. One
 * that a Task of the Bot still works on stays with the Task, whose files are there.
 */
async function endCloudComputers(deps: RunDeps, { sessionIds, teamId, userId }: BotDeletion) {
  for (const workId of sessionIds) {
    const owner = { workId, teamId, userId }
    const user = await agentConversations().findOne(
      { ...onDevice(userId, cloudDeviceId(owner)), sessionId: { $nin: sessionIds } },
      { projection: { _id: 1 } },
    )

    if (!user) await (deps.endCloudWork ?? endCloud)(owner)
  }
}

async function eraseAll(deps: RunDeps, deletion: BotDeletion, held: () => Promise<boolean>) {
  await revokeAccess(deletion)
  await (deps.stopImages ?? stopBotImages)(deletion._id)
  await eraseTriggers(deletion)
  await endCloudComputers(deps, deletion)
  const files = await eraseFiles(deps, deletion, held)
  const whatsapp = await eraseWhatsapp(deletion)

  await eraseRows(deletion)

  return files ?? whatsapp
}

/** Folders still kept on a runtime. One that is off is asked again; it never holds the rest up. */
async function eraseHomes(deps: RunDeps, deletion: BotDeletion) {
  for (const home of deletion.homes) {
    const done = await (deps.reclaimHome ?? reclaim)(deletion.teamId, home).catch(() => false)

    if (done) await botDeletions().updateOne({ _id: deletion._id }, { $pull: { homes: home } })
  }
}

/** One pass over one deletion, by whoever holds its lease. */
export async function runBotDeletion(deps: RunDeps, id: string): Promise<void> {
  const at = clock(deps)
  const leaseId = randomUUID()
  const deletion = await botDeletions().findOneAndUpdate(
    {
      _id: id,
      $and: [
        { $or: [{ state: 'running' }, { recheckAt: { $lte: at } }] },
        { $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: at } }] },
      ],
    },
    { $set: { leaseId, leaseUntil: new Date(at.getTime() + LEASE_MS) } },
    { returnDocument: 'after' },
  )

  if (!deletion) return
  const own = { _id: id, leaseId }
  let renewed = at.getTime()
  const held = async () => {
    const now = clock(deps).getTime()

    if (now - renewed < LEASE_MS / 5) return true
    renewed = now

    return (
      (
        await botDeletions().updateOne(own, {
          $set: { leaseUntil: new Date(now + LEASE_MS) },
        })
      ).matchedCount === 1
    )
  }
  let waiting: BotDeletionWait | undefined

  try {
    if (!deletion.recheckedAt) waiting = await eraseAll(deps, deletion, held)
    if (!waiting) await eraseHomes(deps, deletion)
  } catch (error) {
    waiting = 'retry'
    logError('mexerica.bot_deletion.pass_failed', error, { session_id: id })
  }
  const now = clock(deps)
  const free = { leaseId: '' as const, leaseUntil: '' as const }

  if (waiting) {
    await botDeletions().updateOne(own, {
      $set: {
        waiting,
        updatedAt: now,
        ...(deletion.state === 'done' ? { recheckAt: new Date(now.getTime() + RETRY_MS) } : {}),
      },
      $unset: free,
    })

    return
  }
  if (deletion.state === 'running') {
    await botDeletions().updateOne(own, {
      $set: {
        state: 'done',
        finishedAt: now,
        updatedAt: now,
        recheckAt: new Date(now.getTime() + RECHECK_MS),
      },
      $unset: { ...free, waiting: '' },
    })
    logEvent('info', 'mexerica.bot_deletion.done', { session_id: id })

    return
  }
  // The name goes with the last look; the ids stay, so a late turn never brings the Bot back.
  const last = now.getTime() - (deletion.finishedAt ?? now).getTime() >= HOME_GIVE_UP_MS

  await botDeletions().updateOne(own, {
    $set: {
      updatedAt: now,
      recheckedAt: deletion.recheckedAt ?? now,
      ...(last ? { homes: [] } : { recheckAt: new Date(now.getTime() + HOME_RETRY_MS) }),
    },
    $unset: { ...free, waiting: '', ...(last ? { name: '', recheckAt: '' } : {}) },
  })
}

/** Takes up what a stopped server or a place that did not answer left, oldest first. */
export async function sweepBotDeletions(deps: RunDeps, limit = 20) {
  await ensureBotDeletionIndexes()
  const at = clock(deps)
  const due = await botDeletions()
    .find({ $or: [{ state: 'running' }, { recheckAt: { $lte: at } }] }, { projection: { _id: 1 } })
    .sort({ updatedAt: 1 })
    .limit(limit)
    .toArray()

  for (const { _id } of due) await runBotDeletion(deps, _id)
}
