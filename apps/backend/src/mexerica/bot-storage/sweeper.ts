// Keeps what a bot's chats exchange (MEP-180): the transfer store forgets a file after 24 h, so a
// sweep copies each finished batch of a bot's conversations into the bot's private space before
// then, under "recebidos" (what the person sent) or "gerados" (what the agent delivered). It only
// reads Nuphos's transfer records and never changes them.
import { basename } from 'node:path'

import { MongoServerError } from 'mongodb'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { isBot } from '@/lib/agent/db/access'
import { isBotChat } from '@/lib/agent/db/archive'
import { logEvent } from '@/lib/observability'
import { getStorageProvider } from '@/lib/storage'
import { fileTransferGroups, fileTransferItems } from '@/models'

import { botSpace, createPendingFile, receiveFile } from './files'
import { fileName } from './names'
import { LocalDiskProvider } from './providers/local'
import { botStorageRoot } from './root'
import { ensureBotStorageIndexes, storageFiles, storageTransferSweeps } from './store'
import { TICKET_TTL_MS } from './ticket'
import { purgeExpiredTrash } from './trash'

import type { BotStorageContext } from './files'
import type { StorageProvider } from '@/lib/storage'
import type { FileTransferGroup, FileTransferItem } from '@/models'

const HOUR_MS = 60 * 60 * 1000
const WINDOW_MS = 24 * HOUR_MS
const LAGGING_MS = 6 * HOUR_MS
// A batch whose copy failed waits this long, doubling up to an hour, before it is tried again.
const RETRY_MS = 2 * 60 * 1000
// Past the link's life, and long enough for a slow upload that is still arriving.
const STALE_UPLOAD_MS = Math.max(TICKET_TTL_MS, HOUR_MS)

export type SweepDeps = {
  context: BotStorageContext
  source: () => StorageProvider
  fetch?: typeof fetch
  now?: () => Date
}

type Bot = { teamId: string; sessionId: string; userId: string }

/** The bot a batch belongs to: posted in the bot itself or in its owner's 1:1 chat with it. */
async function botOf(group: FileTransferGroup): Promise<Bot | null> {
  if (!group.sessionId) return null
  const conversation = await getConversationBySessionId(group.sessionId)
  const teamId = group.teamId.toHexString()

  if (conversation?.teamId !== teamId) return null
  let bot = isBot(conversation) ? conversation : null

  if (!bot && isBotChat(conversation)) {
    const botId = conversation.agentSessionIds?.[0]
    const found = botId ? await getConversationBySessionId(botId) : null

    bot = found && isBot(found) && found.userId === conversation.userId ? found : null
  }
  // A bot is its owner's alone; a batch someone else made is not the owner's to keep.
  if (bot?.teamId !== teamId || bot.userId !== group.userId) return null

  return { teamId, sessionId: bot.sessionId, userId: bot.userId }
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
    // Another sweep holds this item: it only counts as copied once that copy is in.
    if (error instanceof MongoServerError && error.code === 11000) {
      const held = await storageFiles().findOne({
        spaceId: space._id,
        'origin.transferItemId': item._id.toHexString(),
      })

      return held?.state === 'ready'
    }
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

async function sweepGroup(
  deps: SweepDeps,
  group: FileTransferGroup,
  at: Date,
  result: { copied: number; retry: number; lagging: number },
) {
  const bot = await botOf(group)
  let complete = true

  if (bot) {
    const items = await fileTransferItems().find({ groupId: group._id }).toArray()

    // The batch turns ready before its items are written; until every item is settled, or when
    // none is there yet, it is not done.
    if (items.length === 0 || items.some((item) => item.status === 'pending')) complete = false
    for (const item of items.filter((each) => each.status === 'ready')) {
      if (await copyItem(deps, bot, group, item)) result.copied++
      else complete = false
    }
  }
  const id = group._id.toHexString()
  const expiresAt = new Date(at.getTime() + 2 * WINDOW_MS)

  if (complete) {
    await storageTransferSweeps().updateOne(
      { _id: id },
      { $set: { at }, $unset: { retryAfter: '', attempts: '' }, $setOnInsert: { expiresAt } },
      { upsert: true },
    )
  } else {
    const previous = await storageTransferSweeps().findOne({ _id: id })
    const attempts = (previous?.attempts ?? 0) + 1
    const wait = Math.min(RETRY_MS * 2 ** (attempts - 1), HOUR_MS)

    await storageTransferSweeps().updateOne(
      { _id: id },
      {
        $set: { at, retryAfter: new Date(at.getTime() + wait), attempts },
        $setOnInsert: { expiresAt },
      },
      { upsert: true },
    )
    result.retry++
    if (at.getTime() - group.createdAt.getTime() > LAGGING_MS) result.lagging++
  }
}

/** One pass over the last day's finished batches; returns what it did, counts only. */
export async function sweepTransfers(deps: SweepDeps, limit = 200) {
  const at = (deps.now ?? (() => new Date()))()
  const result = { copied: 0, retry: 0, lagging: 0 }
  // Batches already copied are skipped before the limit counts, so a long day never makes the
  // sweep read the same finished batches over and over.
  const cursor = fileTransferGroups()
    .find({
      status: { $in: ['ready', 'partial'] },
      sessionId: { $exists: true },
      createdAt: { $gte: new Date(at.getTime() - WINDOW_MS) },
    })
    .sort({ createdAt: 1, _id: 1 })
    .batchSize(limit)
  let handled = 0
  let page: FileTransferGroup[] = []

  const flush = async () => {
    const done = new Set(
      (
        await storageTransferSweeps()
          .find(
            {
              _id: { $in: page.map((group) => group._id.toHexString()) },
              $or: [{ retryAfter: { $exists: false } }, { retryAfter: { $gt: at } }],
            },
            { projection: { _id: 1 } },
          )
          .toArray()
      ).map((row) => row._id),
    )

    for (const group of page) {
      if (handled >= limit) break
      if (done.has(group._id.toHexString())) continue
      handled++
      await sweepGroup(deps, group, at, result)
    }
    page = []
  }

  for await (const group of cursor) {
    page.push(group)
    if (page.length >= limit) await flush()
    if (handled >= limit) break
  }
  if (page.length > 0 && handled < limit) await flush()
  await cursor.close()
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
    // The record goes first and only if nobody touched it since: whoever removes it owns the bytes.
    const taken = await storageFiles().deleteOne({
      _id: file._id,
      state: file.state,
      updatedAt: file.updatedAt,
    })

    if (taken.deletedCount === 1) await ctx.provider.remove(file.objectKey)
  }

  return stale.length
}

const SWEEP_EVERY_MS = 60 * 1000

function liveDeps(): SweepDeps {
  const settings = config.mexericaBotStorage

  return {
    context: {
      provider: new LocalDiskProvider(botStorageRoot(settings.dir)),
      maxFileBytes: settings.maxFileBytes,
      trashDays: settings.trashDays,
    },
    source: () => getStorageProvider(),
  }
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
