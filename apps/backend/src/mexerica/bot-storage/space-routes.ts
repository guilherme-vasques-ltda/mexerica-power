import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { createPendingFile, fileInSpace, listFiles, moveFile, publicFile } from './files'
import { failed, json, nameOf, parsed, personOnly } from './http'
import { objectUrl, signStorageTicket } from './ticket'
import { deleteForever, restoreFile, trashFile } from './trash'
import { spaceUsage } from './usage'

import type { SpaceAccess } from './access'
import type { ConnectionDeps } from './connections'
import type { BotStorageContext } from './files'
import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { AuthVariables } from '@/middleware/auth'
import type { Context, Hono } from 'hono'

export type BotStorageRouteDeps = {
  settings: () => MexericaBotStorageSettings
  context: (settings: MexericaBotStorageSettings) => BotStorageContext
  connections?: ConnectionDeps
}

type Ctx = Context<{ Variables: AuthVariables }>

const uploadBody = z.object({
  folder: z.string().max(1024),
  name: z.string().max(1024),
  size: z.number().int().min(0),
  contentType: z.string().max(255).optional(),
})
const moveBody = z
  .object({ folder: z.string().max(1024).optional(), name: z.string().max(1024).optional() })
  .refine((body) => body.folder !== undefined || body.name !== undefined)

function folderIn(access: SpaceAccess, value: unknown): string {
  const folder = access.folder(value)

  if (folder === null) throw new AppError(400, 'storage_invalid_folder', 'Invalid folder')

  return folder
}

function writable(access: SpaceAccess): SpaceAccess {
  if (!access.write) throw new AppError(403, 'storage_read_only', 'You can only view these files')

  return access
}

/**
 * The file routes of one kind of space under `prefix`, e.g. "/bots/:sessionId". `open` turns
 * the request into the caller's access, or throws; `ready` throws while the kind is off.
 */
export function registerSpaceRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  prefix: string,
  open: (c: Ctx) => Promise<SpaceAccess>,
  ready: () => BotStorageContext,
) {
  const base = `${prefix}/mexerica-storage`
  const enter = async (c: Ctx) => {
    const ctx = ready()

    return { ctx, access: await open(c) }
  }
  const file = (access: SpaceAccess, c: Ctx) =>
    fileInSpace(access.space, c.req.param('fileId') ?? '').catch(failed)

  app.get(`${base}/files`, async (c) => {
    const { access } = await enter(c)
    const trash = c.req.query('trash') === 'true'
    const folder = trash ? '' : folderIn(access, c.req.query('folder') ?? access.top)

    return c.json({ ...(await listFiles(access.space, folder, trash)), canWrite: access.write })
  })

  app.get(`${base}/usage`, async (c) => {
    const { access } = await enter(c)

    return c.json(await spaceUsage(access.space))
  })

  app.post(`${base}/files`, async (c) => {
    const { ctx, access } = await enter(c)
    const body = parsed(uploadBody, await json(c))
    const created = await createPendingFile(ctx, writable(access).space, {
      folder: folderIn(access, body.folder),
      name: nameOf(body.name),
      size: body.size,
      contentType: body.contentType ?? 'application/octet-stream',
      origin: { kind: 'upload' },
      createdBy: { userId: access.userId },
    }).catch(failed)
    const { ticket, expiresAt } = signStorageTicket(created._id, 'put')

    return c.json(
      {
        file: publicFile(created),
        upload: { method: 'PUT', url: objectUrl(ticket), expiresAt: expiresAt.toISOString() },
      },
      201,
    )
  })

  app.get(`${base}/files/:fileId/download`, async (c) => {
    const { access } = await enter(c)
    const found = await file(access, c)

    if (found.state !== 'ready')
      throw new AppError(409, 'storage_file_unavailable', 'This file is not available')
    const { ticket, expiresAt } = signStorageTicket(found._id, 'get')

    return c.json({ url: objectUrl(ticket), expiresAt: expiresAt.toISOString() })
  })

  app.patch(`${base}/files/:fileId`, async (c) => {
    const { ctx, access } = await enter(c)
    const body = parsed(moveBody, await json(c))
    const moved = await moveFile(ctx, await file(writable(access), c), {
      ...(body.folder === undefined ? {} : { folder: folderIn(access, body.folder) }),
      ...(body.name === undefined ? {} : { name: nameOf(body.name) }),
    }).catch(failed)

    return c.json({ file: publicFile(moved) })
  })

  app.post(`${base}/files/:fileId/trash`, async (c) => {
    const { ctx, access } = await enter(c)

    return c.json({
      file: publicFile(await trashFile(ctx, await file(writable(access), c)).catch(failed)),
    })
  })

  app.post(`${base}/files/:fileId/restore`, async (c) => {
    const { ctx, access } = await enter(c)

    return c.json({
      file: publicFile(await restoreFile(ctx, await file(writable(access), c)).catch(failed)),
    })
  })

  app.delete(`${base}/files/:fileId`, async (c) => {
    personOnly(c)
    const { ctx, access } = await enter(c)

    if (!access.purge)
      throw new AppError(
        403,
        'storage_person_only',
        'Only the person who pays for these files can delete them for good',
      )
    await deleteForever(ctx, await file(access, c)).catch(failed)

    return c.json({ ok: true })
  })
}
