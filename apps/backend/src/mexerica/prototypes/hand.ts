// Hands a page of an archived Bot to another Bot of the same person (MEP-2213).
import { MongoServerError } from 'mongodb'

import { copyFile } from '../bot-storage/copy-file'
import { BotStorageError, botSpace } from '../bot-storage/files'
import { storageFiles } from '../bot-storage/store'
import { deleteForever, trashFile } from '../bot-storage/trash'

import { prototypes } from './store'

import type { StorageBot } from '../bot-storage/bots'
import type { BotStorageContext } from '../bot-storage/files'

/** The value itself, or the first numbered one that is not taken. */
function free(value: string, taken: Set<string>, numbered: (n: number) => string): string {
  if (!taken.has(value)) return value
  for (let n = 2; ; n++) if (!taken.has(numbered(n))) return numbered(n)
}

/**
 * The newest version is copied to the other Bot's Drive and the line of versions goes on there.
 * The line keeps its id, which is what a published page is tied to, so its address stays. Every
 * file stays in the first Bot's Drive.
 */
export async function handPrototype(
  ctx: BotStorageContext,
  from: StorageBot,
  to: StorageBot,
  artifactId: string,
): Promise<{ artifactId: string; fileId: string }> {
  const line = await prototypes().findOne({
    teamId: from.teamId,
    botId: from.sessionId,
    artifactId,
  })
  const latest = line?.versions.at(-1)
  const file = latest && (await storageFiles().findOne({ _id: latest.fileId }))

  if (!line || !file) throw new BotStorageError(404, 'not_found', 'File not found')
  const others = await prototypes()
    .find({ teamId: to.teamId, botId: to.sessionId }, { projection: { artifactId: 1, folder: 1 } })
    .toArray()
  const id = free(
    artifactId,
    new Set(others.map((other) => other.artifactId)),
    (n) => `${artifactId.slice(0, 58)}-${String(n)}`,
  )
  const folder = free(
    line.folder,
    new Set(others.map((other) => other.folder)),
    (n) => `${line.folder} (${String(n)})`,
  )
  const copy = await copyFile(ctx, await botSpace(to), file, folder, to.userId)
  const { matchedCount } = await prototypes()
    .updateOne(
      { _id: line._id, botId: from.sessionId, last: line.last },
      {
        $set: {
          botId: to.sessionId,
          artifactId: id,
          folder,
          versions: [{ ...latest, fileId: copy._id }],
          updatedAt: new Date(),
        },
      },
    )
    .catch((error: unknown) => {
      if (error instanceof MongoServerError && error.code === 11000) return { matchedCount: 0 }
      throw error
    })

  if (!matchedCount) {
    await deleteForever(ctx, await trashFile(ctx, copy))
    throw new BotStorageError(409, 'conflict', 'The page changed meanwhile')
  }

  return { artifactId: id, fileId: copy._id }
}
