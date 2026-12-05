// Routes for per-bot storage (MEP-180), announced on /agent/mexerica-storage/capabilities. An app
// asks before showing anything; a server without them answers 404 and the app shows nothing new.
// A bot's private space is its owner's alone: nobody else, a team admin included, lists or opens it.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { getReadableConversation } from '@/lib/agent/db'
import { conversationAccess, isBot } from '@/lib/agent/db/access'
import { AppError } from '@/lib/errors'
import { readTeamIdCandidate, resolveVerifiedTeamId } from '@/routes/agent/team-scope'

import {
  BotStorageError,
  botSpace,
  createPendingFile,
  fileInSpace,
  listFiles,
  moveFile,
  publicFile,
  receiveFile,
} from './files'
import { botFolder, fileName } from './names'
import { LocalDiskProvider } from './providers/local'
import { botStorageRoot } from './root'
import { Semaphore } from './semaphore'
import { storageFiles } from './store'
import { startBotStorageSweep } from './sweeper'
import { signStorageTicket, verifyStorageTicket } from './ticket'
import { deleteForever, restoreFile, trashFile } from './trash'
import { spaceUsage } from './usage'

import type { BotStorageContext } from './files'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

/** What this server supports, each key present only when on: an old app reads none of them. */
export function botStorageCapabilities(settings: Pick<MexericaBotStorageSettings, 'enabled'>) {
  return settings.enabled ? { botStorage: true } : {}
}

function unavailable(): never {
  throw new AppError(404, 'mexerica_storage_disabled', 'This server does not support this')
}

function failed(error: unknown): never {
  if (error instanceof BotStorageError) throw new AppError(error.status, error.code, error.message)
  throw error
}

const uploadBody = z.object({
  folder: z.string().max(1024),
  name: z.string().max(1024),
  size: z.number().int().min(0),
  contentType: z.string().max(255).optional(),
})
const moveBody = z
  .object({ folder: z.string().max(1024).optional(), name: z.string().max(1024).optional() })
  .refine((body) => body.folder !== undefined || body.name !== undefined)

async function json(c: Context): Promise<unknown> {
  try {
    return (await c.req.json()) as unknown
  } catch {
    throw new AppError(400, 'invalid_request', 'Invalid request')
  }
}

function parsed<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)

  if (!result.success) throw new AppError(400, 'invalid_request', 'Invalid request')

  return result.data
}

function folderOf(value: unknown): string {
  const folder = botFolder(value)

  if (folder === null) throw new AppError(400, 'storage_invalid_folder', 'Invalid folder')

  return folder
}

function nameOf(value: unknown): string {
  const name = fileName(value)

  if (name === null) throw new AppError(400, 'storage_invalid_name', 'Invalid file name')

  return name
}

/** The caller's own bot; anything else answers as if it did not exist. */
async function ownBot(c: Context<{ Variables: AuthVariables }>) {
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const bot = await getReadableConversation(c.req.param('sessionId') ?? '', userId, teamId)

  if (!bot?.teamId || !isBot(bot) || conversationAccess(bot, userId) !== 'owner')
    throw new AppError(404, 'not_found', 'Bot not found')

  return { userId, bot: { teamId: bot.teamId, sessionId: bot.sessionId, userId: bot.userId } }
}

/** Deleting for good is the person's alone: a token minted for an agent run is refused. */
function personOnly(c: Context<{ Variables: AuthVariables }>) {
  if (c.get('agentRun') || c.get('previewConversationOwnerUserId'))
    throw new AppError(403, 'storage_person_only', 'Only the person can do this')
}

function objectUrl(ticket: string): string {
  const base = config.agent.publicBackendUrl ?? config.auth.publicBaseUrl

  return `${base.replace(/\/$/u, '')}/mexerica-storage/objects/${ticket}`
}

export type BotStorageRouteDeps = {
  settings: () => MexericaBotStorageSettings
  context: (settings: MexericaBotStorageSettings) => BotStorageContext
}

const uploads = new Map<number, Semaphore>()

const liveDeps: BotStorageRouteDeps = {
  settings: () => config.mexericaBotStorage,
  context: (settings) => ({
    provider: new LocalDiskProvider(botStorageRoot(settings.dir)),
    maxFileBytes: settings.maxFileBytes,
    trashDays: settings.trashDays,
  }),
}

/** The signed-in routes, mounted under /agent. */
export function createBotStorageRoutes(deps: Partial<BotStorageRouteDeps> = {}) {
  const { settings, context } = { ...liveDeps, ...deps }
  const app = new Hono<{ Variables: AuthVariables }>()
  const enabled = () => {
    const current = settings()

    if (!current.enabled) unavailable()

    return context(current)
  }
  const space = async (c: Context<{ Variables: AuthVariables }>) => {
    const ctx = enabled()
    const { userId, bot } = await ownBot(c)

    return { ctx, userId, bot, space: await botSpace(bot) }
  }

  app.get('/mexerica-storage/capabilities', (c) => c.json(botStorageCapabilities(settings())))

  app.get('/bots/:sessionId/mexerica-storage/files', async (c) => {
    const { space: own } = await space(c)
    const trash = c.req.query('trash') === 'true'
    const folder = trash ? '' : folderOf(c.req.query('folder') ?? 'recebidos')

    return c.json(await listFiles(own, folder, trash))
  })

  app.get('/bots/:sessionId/mexerica-storage/usage', async (c) => {
    const { space: own } = await space(c)

    return c.json(await spaceUsage(own))
  })

  app.post('/bots/:sessionId/mexerica-storage/files', async (c) => {
    const { ctx, userId, space: own } = await space(c)
    const body = parsed(uploadBody, await json(c))
    const file = await createPendingFile(ctx, own, {
      folder: folderOf(body.folder),
      name: nameOf(body.name),
      size: body.size,
      contentType: body.contentType ?? 'application/octet-stream',
      origin: { kind: 'upload' },
      createdBy: { userId },
    }).catch(failed)
    const { ticket, expiresAt } = signStorageTicket(file._id, 'put')

    return c.json(
      {
        file: publicFile(file),
        upload: { method: 'PUT', url: objectUrl(ticket), expiresAt: expiresAt.toISOString() },
      },
      201,
    )
  })

  app.get('/bots/:sessionId/mexerica-storage/files/:fileId/download', async (c) => {
    const { space: own } = await space(c)
    const file = await fileInSpace(own, c.req.param('fileId')).catch(failed)

    if (file.state !== 'ready')
      throw new AppError(409, 'storage_file_unavailable', 'This file is not available')
    const { ticket, expiresAt } = signStorageTicket(file._id, 'get')

    return c.json({ url: objectUrl(ticket), expiresAt: expiresAt.toISOString() })
  })

  app.patch('/bots/:sessionId/mexerica-storage/files/:fileId', async (c) => {
    const { ctx, space: own } = await space(c)
    const body = parsed(moveBody, await json(c))
    const file = await fileInSpace(own, c.req.param('fileId')).catch(failed)
    const moved = await moveFile(ctx, file, {
      ...(body.folder === undefined ? {} : { folder: folderOf(body.folder) }),
      ...(body.name === undefined ? {} : { name: nameOf(body.name) }),
    }).catch(failed)

    return c.json({ file: publicFile(moved) })
  })

  app.post('/bots/:sessionId/mexerica-storage/files/:fileId/trash', async (c) => {
    const { ctx, space: own } = await space(c)
    const file = await fileInSpace(own, c.req.param('fileId')).catch(failed)

    return c.json({ file: publicFile(await trashFile(ctx, file)) })
  })

  app.post('/bots/:sessionId/mexerica-storage/files/:fileId/restore', async (c) => {
    const { ctx, space: own } = await space(c)
    const file = await fileInSpace(own, c.req.param('fileId')).catch(failed)

    return c.json({ file: publicFile(await restoreFile(ctx, file).catch(failed)) })
  })

  app.delete('/bots/:sessionId/mexerica-storage/files/:fileId', async (c) => {
    personOnly(c)
    const { ctx, space: own } = await space(c)
    const file = await fileInSpace(own, c.req.param('fileId')).catch(failed)

    await deleteForever(ctx, file).catch(failed)

    return c.json({ ok: true })
  })

  return app
}

/**
 * The bytes themselves, for the disk provider only: a short signed ticket stands in for the
 * sign-in, so an app or the runtime can put or get one file without a bearer token. Mounted at
 * the root as /mexerica-storage.
 */
export function createBotStorageObjectRoutes(deps: Partial<BotStorageRouteDeps> = {}) {
  const { settings, context } = { ...liveDeps, ...deps }
  const app = new Hono()

  app.put('/objects/:ticket', async (c) => {
    const current = settings()

    if (!current.enabled) unavailable()
    const ticket = verifyStorageTicket(c.req.param('ticket'), 'put')

    if (!ticket) throw new AppError(403, 'storage_ticket_invalid', 'This link has expired')
    const body = c.req.raw.body

    if (!body) throw new AppError(400, 'invalid_request', 'Invalid request')
    let slots = uploads.get(current.concurrentUploads)

    if (!slots) {
      slots = new Semaphore(current.concurrentUploads)
      uploads.set(current.concurrentUploads, slots)
    }
    const release = slots.tryAcquire()

    if (!release) throw new AppError(503, 'storage_busy', 'Too many uploads at once. Try again.')
    try {
      const file = await receiveFile(context(current), ticket.f, body).catch(failed)

      return c.json({ file: publicFile(file) })
    } finally {
      release()
    }
  })

  app.get('/objects/:ticket', async (c) => {
    const current = settings()

    if (!current.enabled) unavailable()
    const ticket = verifyStorageTicket(c.req.param('ticket'), 'get')

    if (!ticket) throw new AppError(403, 'storage_ticket_invalid', 'This link has expired')
    const file = await storageFiles().findOne({ _id: ticket.f, state: 'ready' })
    const stored = file && (await context(current).provider.read(file.objectKey))

    if (!file || !stored) throw new AppError(404, 'not_found', 'File not found')

    return new Response(stored.body, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(stored.size),
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cache-Control': 'private, no-store',
      },
    })
  })

  return app
}

startBotStorageSweep()
