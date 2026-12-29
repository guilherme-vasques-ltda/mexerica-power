// Keeps every interactive page a Bot shows in the Bot's Drive, one file per version (MEP-2206).
import { createHash, randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { config } from '@/config'
import { logEvent } from '@/lib/observability'

import { botOfConversation } from '../bot-storage/bots'
import { storageContext } from '../bot-storage/context'
import { botSpace, createPendingFile, receiveFile } from '../bot-storage/files'
import { fileName } from '../bot-storage/names'
import { storageFiles } from '../bot-storage/store'

import { previousProposal } from './proposal'
import { ensurePrototypeIndexes, prototypes } from './store'
import { writePrototype } from './write'

import type { StorageBot } from '../bot-storage/bots'
import type { BotStorageContext } from '../bot-storage/files'
import type { Prototype, PrototypeVersion } from './store'
import type { KeptPage } from '@/lib/agent/tools-skilled/artifact-tool'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

export type PrototypeInput = {
  artifactId: string
  title: string
  content: string
  compareWithVersion?: number
}

/** The title as a folder and file name a person can read on any system. */
function nameFrom({ title, artifactId }: PrototypeInput): string {
  const clean = Array.from(title.replace(/[/\\:*?"<>|\p{Cc}]/gu, ' '))
    .slice(0, 60)
    .join('')
    .replace(/\s+/gu, ' ')
    .trim()

  return fileName(clean) ?? artifactId
}

/** The page's line of versions, made on its first save under a folder no other page uses. */
async function lineOf(bot: StorageBot, input: PrototypeInput): Promise<Prototype> {
  await ensurePrototypeIndexes()
  const key = { teamId: bot.teamId, botId: bot.sessionId, artifactId: input.artifactId }
  const name = nameFrom(input)

  for (let n = 1; ; n++) {
    const found = await prototypes().findOne(key)

    if (found) return found
    const at = new Date()
    const suffix = n === 1 ? '' : ` (${String(n)})`
    const line: Prototype = {
      _id: randomUUID(),
      ...key,
      userId: bot.userId,
      title: input.title,
      folder: `artifacts/${name}${suffix}`,
      last: 0,
      versions: [],
      createdAt: at,
      updatedAt: at,
    }

    try {
      await prototypes().insertOne(line)

      return line
    } catch (error) {
      // Another save made this line, or another page has this folder: look again.
      if (!(error instanceof MongoServerError && error.code === 11000) || n > 200) throw error
    }
  }
}

/** Whether a version's file can still be opened: not in the trash and not deleted. */
export async function openFiles(versions: readonly PrototypeVersion[]): Promise<Set<string>> {
  const files = await storageFiles()
    .find(
      {
        _id: { $in: versions.map((version) => version.fileId) },
        state: 'ready',
        trashedAt: { $exists: false },
      },
      { projection: { _id: 1 } },
    )
    .toArray()

  return new Set(files.map((file) => file._id))
}

/** Saves the page as the next version; the same page as the last one is not saved twice. */
export async function savePrototype(
  ctx: BotStorageContext,
  bot: StorageBot,
  input: PrototypeInput,
): Promise<PrototypeVersion> {
  const { _id } = await lineOf(bot, input)

  return writePrototype(_id, async (verify) => {
    const line = await prototypes().findOne({
      _id,
      botId: bot.sessionId,
      deletingPage: { $exists: false },
      erasingAccountSpaces: { $exists: false },
    })

    if (!line) throw new Error('The prototype was deleted or moved')
    await verify()

    return saveVersion(ctx, bot, input, line)
  })
}

async function saveVersion(
  ctx: BotStorageContext,
  bot: StorageBot,
  input: PrototypeInput,
  line: Prototype,
) {
  const bytes = Buffer.from(input.content)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const latest = line.versions.at(-1)

  if (latest?.sha256 === sha256 && (await openFiles([latest])).size) return latest
  const claimed = await prototypes().findOneAndUpdate(
    { _id: line._id },
    { $inc: { last: 1 } },
    { returnDocument: 'after' },
  )

  if (!claimed) throw new Error('The prototype was deleted')
  const pending = await createPendingFile(ctx, await botSpace(bot), {
    folder: line.folder,
    name: `${nameFrom(input)} v${String(claimed.last)}.html`,
    size: bytes.byteLength,
    contentType: 'text/html',
    origin: { kind: 'agent', prototypeId: line._id, prototypeBotId: bot.sessionId },
    createdBy: { botSessionId: bot.sessionId },
  })
  const file = await receiveFile(ctx, pending._id, new Blob([bytes]).stream())
  const version: PrototypeVersion = {
    version: claimed.last,
    title: input.title,
    fileId: file._id,
    sha256,
    createdAt: file.updatedAt,
  }

  await prototypes().updateOne(
    { _id: line._id },
    {
      $push: { versions: { $each: [version], $sort: { version: 1 } } },
      $set: { title: input.title, updatedAt: version.createdAt },
    },
  )

  return version
}

/**
 * What `render_artifact` does with an HTML page: keeps it while the Bot's owner drives the turn,
 * the rule of the Bot's own file tools. A failure never takes the page from the chat, whose card
 * offers to save it again.
 */
export async function keepPrototype(
  ctx: PreviewToolContext,
  input: PrototypeInput,
  deps: { enabled?: () => boolean; context?: () => BotStorageContext } = {},
): Promise<KeptPage | undefined> {
  if (!(deps.enabled ?? (() => config.mexericaBotStorage.enabled))()) return undefined
  const bot = await botOfConversation(ctx.sessionId, ctx.teamId).catch(() => null)
  const owner = ctx.conversationOwnerUserId ?? ctx.userId

  if (bot?.userId !== owner || ctx.userId !== owner) return undefined
  const botId = bot.sessionId

  try {
    const { version, fileId } = await savePrototype((deps.context ?? storageContext)(), bot, input)

    const prior = input.compareWithVersion
    const proposal =
      prior && prior < version && config.mexericaBotStorage.pageComments !== false
        ? await previousProposal(ctx, bot, input.artifactId, prior).catch(() => undefined)
        : undefined

    return {
      botId,
      version,
      fileId,
      result: `Saved in your Drive as version ${String(version)}.`,
      ...(proposal ? { proposal } : {}),
    }
  } catch (error) {
    logEvent('warn', 'prototypes.save_failed', {
      message: error instanceof Error ? error.message : String(error),
    })

    return {
      botId,
      result: 'It could not be saved in your Drive. The person can try again on the card.',
    }
  }
}
