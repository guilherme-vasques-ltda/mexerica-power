// The person asks for a copy of their bot or of its conversations (MEP-180 S10); each lands as a file
// of the bot's own space, within the request. Few run at once, and none holds a whole file in memory.
import { createReadStream } from 'node:fs'
import { mkdtemp, open, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'

import { z } from 'zod'

import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'

import { botAccess } from './access'
import { botBackup } from './backup'
import { exportConversations } from './conversation-export'
import { createPendingFile, now, publicFile, receiveFile } from './files'
import { failed, json, parsed, personOnly } from './http'
import { Semaphore } from './semaphore'

import type { BotStorageContext } from './files'
import type { StorageFileOrigin, StorageSpace } from './types'
import type { AuthVariables } from '@/middleware/auth'
import type { Context, Hono } from 'hono'

type Ctx = Context<{ Variables: AuthVariables }>

const exportRequest = z.object({ conversationId: z.string().min(1).max(200).optional() }).strict()

const stamp = (at: Date) => at.toISOString().slice(0, 16).replace(':', 'h')

/** Two copies at a time on this server, one per person; anyone past that is asked to wait. */
/** An export goes through the server's scratch disk before the quota sees it, so it has a bound of its own. */
export const EXPORT_MAX_BYTES = 256 * 1024 * 1024

/** The most one export writes: its own bound, or a file's, whichever is smaller. */
export const exportCap = (maxFileBytes: number) => Math.min(EXPORT_MAX_BYTES, maxFileBytes)

const server = new Semaphore(2)
const people = new Set<string>()

/** A slot for one copy, or a 429; the caller lets it go when done. */
export function copySlot(userId: string): () => void {
  const release = people.has(userId) ? null : server.tryAcquire()

  if (!release)
    throw new AppError(429, 'storage_export_busy', 'Another copy is being made; try again soon')
  people.add(userId)

  return () => {
    people.delete(userId)
    release()
  }
}

async function withSlot<T>(userId: string, run: () => Promise<T>) {
  const release = copySlot(userId)

  try {
    return await run()
  } finally {
    release()
  }
}

/** Stores bytes of a known size; past the limit or the quota, nothing is written. */
async function store(
  ctx: BotStorageContext,
  space: StorageSpace,
  userId: string,
  file: { folder: string; name: string; contentType: string; origin: StorageFileOrigin },
  size: number,
  body: () => ReadableStream<Uint8Array>,
) {
  const pending = await createPendingFile(ctx, space, { ...file, size, createdBy: { userId } })

  return publicFile(await receiveFile(ctx, pending._id, body()))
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
  // A backup is bounded by the import format's own limits (well under 2 MB), so it is built whole.
  app.post('/bots/:sessionId/mexerica-storage/backup', async (c) => {
    const ctx = ready()
    const { userId, space, bot } = await ownBot(c)

    return withSlot(userId, async () => {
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
        bytes.byteLength,
        () => new Blob([bytes]).stream(),
      ).catch(failed)

      return c.json({ file, left })
    })
  })

  // The history has no such bound: it is written to a scratch file as it is read, then stored from
  // there, since a stored file declares its size before its bytes go in.
  app.post('/bots/:sessionId/mexerica-storage/conversations/export', async (c) => {
    const ctx = ready()
    const { conversationId } = parsed(exportRequest, await json(c))
    const { userId, space, bot } = await ownBot(c)

    return withSlot(userId, async () => {
      const at = now(ctx)
      const dir = await mkdtemp(join(tmpdir(), 'mexerica-export-'))
      const path = join(dir, 'conversas.json')

      try {
        const out = await open(path, 'wx', 0o600)
        const result = await exportConversations(bot, userId, out, {
          only: conversationId,
          maxBytes: exportCap(ctx.maxFileBytes),
          at,
        })
          .finally(() => out.close())
          .catch(failed)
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
          result.size,
          () => Readable.toWeb(createReadStream(path)) as ReadableStream<Uint8Array>,
        ).catch(failed)

        return c.json({ file, conversations: result.conversations, left: result.left })
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    })
  })
}
