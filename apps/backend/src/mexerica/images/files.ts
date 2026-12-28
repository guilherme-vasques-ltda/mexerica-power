// A finished image goes to the Bot's private files, like any file the Bot makes.
import { config } from '@/config'
import { storageContext } from '@/mexerica/bot-storage/context'
import {
  BotStorageError,
  botSpace,
  createPendingFile,
  receiveFile,
} from '@/mexerica/bot-storage/files'
import { counts, userUsage } from '@/mexerica/bot-storage/quota'
import { storageFiles } from '@/mexerica/bot-storage/store'
import { holdUnverifiedFile, trashFile } from '@/mexerica/bot-storage/trash'

import { IMAGE_MAX_BYTES } from './fal'

import type { ImageFiles } from './orders'
import type { ImageFile } from './types'
import type { BotStorageContext } from '@/mexerica/bot-storage/files'
import type { StorageBot } from '@/mexerica/bot-storage/bots'

const FOLDER = 'artifacts'

export function botImageFiles(
  context: () => BotStorageContext = () => storageContext(config.mexericaBotStorage),
): ImageFiles {
  const find = async (bot: StorageBot, file: ImageFile) =>
    storageFiles().findOne({ _id: file.id, spaceId: (await botSpace(bot))._id })

  return {
    async room(bot) {
      const ctx = context()

      try {
        const space = await botSpace(bot)
        const location = ctx.place ? await ctx.place(space) : space.location

        if (!counts(location) || !ctx.limit) return true
        const { freeBytes } = await userUsage(bot.userId, await ctx.limit(bot.userId))

        return freeBytes === null || freeBytes >= IMAGE_MAX_BYTES
      } catch (error) {
        if (error instanceof BotStorageError) return false
        throw error
      }
    },
    async save(bot, { name, type, bytes }, begun) {
      const ctx = context()

      try {
        const pending = await createPendingFile(ctx, await botSpace(bot), {
          folder: FOLDER,
          name,
          size: bytes.byteLength,
          contentType: type,
          origin: { kind: 'agent' },
          createdBy: { botSessionId: bot.sessionId },
        })
        const file = { id: pending._id, name: pending.name, type }

        // An upload left unused is dropped by the storage's own clean-up.
        if (!(await begun(file))) return null
        await receiveFile(ctx, file.id, new Blob([Buffer.from(bytes)]).stream())

        return file
      } catch (error) {
        if (error instanceof BotStorageError && (error.status === 507 || error.status === 413))
          return 'no_space'
        throw error
      }
    },
    async saved(bot, file) {
      const found = await find(bot, file)

      return found?.state === 'ready' && !found.safetyHeld
    },
    async holdUnverified(bot, file) {
      const found = await find(bot, file)

      if (found) await holdUnverifiedFile(context(), found)
    },
    async drop(bot, file) {
      const found = await find(bot, file)

      if (found) await trashFile(context(), found)
    },
  }
}
