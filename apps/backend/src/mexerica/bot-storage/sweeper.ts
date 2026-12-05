// Keeps what a bot's chats exchange (MEP-180): the transfer store forgets a file after 24 h, so a
// sweep copies each finished batch of a bot's conversations into the bot's private space before
// then, under "recebidos" (what the person sent) or "gerados" (what the agent delivered). It only
// reads Nuphos's transfer records and never changes them.
import { basename } from 'node:path'

import { MongoServerError } from 'mongodb'

import { config } from '@/config'
import { logEvent } from '@/lib/observability'
import { getStorageProvider } from '@/lib/storage'
import { fileTransferGroups, fileTransferItems } from '@/models'

import { botOfConversation } from './bots'
import { storageContext } from './context'
import { botSpace, createPendingFile, providerFor, receiveFile } from './files'
import { fileName } from './names'
import { ensureBotStorageIndexes, storageFiles, storageTransferSweeps } from './store'
import { TICKET_TTL_MS } from './ticket'
import { purgeExpiredTrash } from './trash'

import type { StorageBot } from './bots'
import type { BotStorageContext } from './files'
import type { StorageProvider } from '@/lib/storage'
import type { FileTransferGroup, FileTransferItem } from '@/models'

const HOUR_MS = 60 * 60 * 1000
const WINDOW_MS = 24 * HOUR_MS
const LAGGING_MS = 6 * HOUR_MS
// Past the link's life, and long enough for a slow upload that is still arriving.
const STALE_UPLOAD_MS = Math.max(TICKET_TTL_MS, HOUR_MS)

export type SweepDeps = {
  context: BotStorageContext
  source: () => StorageProvider
  fetch?: typeof fetch
  now?: () => Date
}

type Bot = StorageBot

/** The bot a batch belongs to, when the bot's owner made the batch: a bot is its owner's alone. */
async function botOf(group: FileTransferGroup): Promise<Bot | null> {
  if (!group.sessionId) return null
  const bot = await botOfConversation(group.sessionId, group.teamId.toHexString())

  return bot?.userId === group.userId ? bot : null
}

function nameOf(item: FileTransferItem): string {
  return fileName(item.fileName) ?? fileName(basename(item.relPath ?? '')) ?? 'arquivo'
}

/** Copies one item once; false when it must be tried again on a later sweep. */
async function copyItem(
  deps: SweepDeps,
  bot: Bot,
  group: FileTransferGroup,
  item: FileTransferItem,
): Promise<boolean> {
  const size = item.actualSize ?? item.declaredSize

  if (size > deps.context.maxFileBytes) return true
  const space = await botSpace(bot)
  let file

  try {
    file = await createPendingFile(deps.context, space, {
      folder: group.direction === 'upload' ? 'recebidos' : 'gerados',
      name: nameOf(item),
      size,
      contentType: item.contentType ?? 'application/octet-stream',
      origin: {
        kind: 'transfer',
        transferGroupId: group._id.toHexString(),
        transferItemId: item._id.toHexString(),
      },
      createdBy:
        group.direction === 'upload' ? { userId: group.userId } : { botSessionId: bot.sessionId },
    })
  } catch (error) {
    // Another sweep already holds this item.
    if (error instanceof MongoServerError && error.code === 11000) return true
    throw error
  }
  try {
    const link = await deps
      .source()
      .presignDownload(
        { bucket: item.bucket, region: item.region, key: item.objectKey },
        file.name,
        300,
      )
    const response = await (deps.fetch ?? fetch)(link.url, { redirect: 'error' })

    if (!response.ok || !response.body) throw new Error('transfer object unavailable')
    await receiveFile(deps.context, file._id, response.body)

    return true
  } catch {
    await storageFiles().deleteOne({ _id: file._id, state: 'pending' })

    return false
  }
}

/** One pass over the last day's finished batches; returns what it did, counts only. */
export async function sweepTransfers(deps: SweepDeps, limit = 200) {
  const at = (deps.now ?? (() => new Date()))()
  const groups = await fileTransferGroups()
    .find({
      status: { $in: ['ready', 'partial'] },
      sessionId: { $exists: true },
      createdAt: { $gte: new Date(at.getTime() - WINDOW_MS) },
    })
    .sort({ createdAt: 1 })
    .limit(limit)
    .toArray()
  const done = new Set(
    (
      await storageTransferSweeps()
        .find(
          { _id: { $in: groups.map((group) => group._id.toHexString()) } },
          { projection: { _id: 1 } },
        )
        .toArray()
    ).map((row) => row._id),
  )
  const result = { copied: 0, retry: 0, lagging: 0 }

  for (const group of groups) {
    const id = group._id.toHexString()

    if (done.has(id)) continue
    const bot = await botOf(group)
    let complete = true

    if (bot) {
      const items = await fileTransferItems()
        .find({ groupId: group._id, status: 'ready' })
        .toArray()

      for (const item of items) {
        if (await copyItem(deps, bot, group, item)) result.copied++
        else complete = false
      }
    }
    if (complete) {
      await storageTransferSweeps().updateOne(
        { _id: id },
        { $setOnInsert: { at, expiresAt: new Date(at.getTime() + 2 * WINDOW_MS) } },
        { upsert: true },
      )
    } else {
      result.retry++
      if (at.getTime() - group.createdAt.getTime() > LAGGING_MS) result.lagging++
    }
  }
  if (result.lagging > 0)
    logEvent('warn', 'mexerica.bot_storage.copy_lagging', { batches: result.lagging })

  return result
}

/** Uploads that never arrived: their record and anything half written go. */
export async function dropStaleUploads(ctx: BotStorageContext, limit = 200): Promise<number> {
  const before = new Date((ctx.now ?? (() => new Date()))().getTime() - STALE_UPLOAD_MS)
  const stale = await storageFiles()
    .find({ state: { $in: ['pending', 'uploading'] }, updatedAt: { $lt: before } })
    .limit(limit)
    .toArray()

  for (const file of stale) {
    await (await providerFor(ctx, file.location)).remove(file.objectKey)
    await storageFiles().deleteOne({ _id: file._id, state: file.state, updatedAt: file.updatedAt })
  }

  return stale.length
}

const SWEEP_EVERY_MS = 60 * 1000

function liveDeps(): SweepDeps {
  return { context: storageContext(), source: () => getStorageProvider() }
}

/**
 * Runs the sweep every minute while the feature is on: copies the bots' batches, empties the
 * trash whose time is up and drops uploads that never arrived. Off, it does nothing.
 */
export function startBotStorageSweep(
  deps: { enabled?: () => boolean; make?: () => SweepDeps } = {},
  firstAfterMs = 30_000,
) {
  const enabled = deps.enabled ?? (() => config.mexericaBotStorage.enabled)
  const make = deps.make ?? liveDeps
  let running = false
  const tick = async () => {
    if (running || !enabled()) return
    running = true
    try {
      const sweep = make()

      await ensureBotStorageIndexes()
      await sweepTransfers(sweep)
      await purgeExpiredTrash(sweep.context)
      await dropStaleUploads(sweep.context)
    } catch {
      logEvent('warn', 'mexerica.bot_storage.sweep_failed', {})
    } finally {
      running = false
    }
  }
  const first = setTimeout(() => void tick(), firstAfterMs)
  const timer = setInterval(() => void tick(), SWEEP_EVERY_MS)

  first.unref()
  timer.unref()

  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
