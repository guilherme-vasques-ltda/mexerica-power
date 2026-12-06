// The person asks for a copy of their bot or of its conversations (MEP-180 S10); each lands as a file
// of the bot's own space. Both are small and bounded, so they run within the request.
import { z } from 'zod'

import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

import { botAccess } from './access'
import { botBackup } from './backup'
import { exportConversations } from './conversation-export'
import { createPendingFile, now, publicFile, receiveFile } from './files'
import { failed, json, parsed, personOnly } from './http'

import type { BotStorageContext } from './files'
import type { StorageFileOrigin, StorageSpace } from './types'
import type { AuthVariables } from '@/middleware/auth'
import type { Context, Hono } from 'hono'

type Ctx = Context<{ Variables: AuthVariables }>

const exportRequest = z.object({ conversationId: z.string().min(1).max(200).optional() }).strict()

const stamp = (at: Date) => at.toISOString().slice(0, 16).replace(':', 'h')

/** Stores bytes already built; past the limit or the quota, nothing is written. */
async function store(
  ctx: BotStorageContext,
  space: StorageSpace,
  userId: string,
  file: { folder: string; name: string; contentType: string; origin: StorageFileOrigin },
  bytes: Uint8Array,
) {
  const pending = await createPendingFile(ctx, space, {
    ...file,
    size: bytes.byteLength,
    createdBy: { userId },
  })

  return publicFile(await receiveFile(ctx, pending._id, new Blob([bytes]).stream()))
}

async function ownBot(c: Ctx) {
  personOnly(c)
  const access = await botAccess(c)
  const bot = await getReadableConversation(
    c.req.param('sessionId') ?? '',
    access.userId,
    access.space.teamId,
  )

  if (!bot) throw new AppError(404, 'not_found', 'Bot not found')

  return { ...access, bot }
}

export function registerBackupRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  ready: () => BotStorageContext,
) {
  app.post('/bots/:sessionId/mexerica-storage/backup', async (c) => {
    const ctx = ready()
    const { userId, space, bot } = await ownBot(c)
    const at = now(ctx)
    const { bytes, left } = await botBackup(bot, at)
    const file = await store(
      ctx,
      space,
      userId,
      {
        folder: 'backups',
        name: `backup-${stamp(at)}.zip`,
        contentType: 'application/zip',
        origin: { kind: 'backup' },
      },
      bytes,
    ).catch(failed)

    return c.json({ file, left })
  })

  app.post('/bots/:sessionId/mexerica-storage/conversations/export', async (c) => {
    const ctx = ready()
    const { conversationId } = parsed(exportRequest, await json(c))
    const { userId, space, bot } = await ownBot(c)
    const at = now(ctx)
    const { bytes, conversations } = await exportConversations(bot, userId, {
      only: conversationId,
      maxBytes: ctx.maxFileBytes,
      at,
    }).catch(failed)
    const file = await store(
      ctx,
      space,
      userId,
      {
        folder: 'conversas',
        name: `conversas-${stamp(at)}.json`,
        contentType: 'application/json',
        origin: { kind: 'export' },
      },
      bytes,
    ).catch(failed)

    return c.json({ file, conversations })
  })
}
