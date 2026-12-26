import { z } from 'zod'

import { AppError } from '@/lib/errors'

import { createFolder, deleteFolder, keepFolder, renameFolder } from '../drive/folders'
import { seedDefaultFolders, systemFolders } from '../drive/default-folders'

import { copyFile } from './copy-file'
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
const copyBody = z.object({ folder: z.string().max(1024).optional() }).strict()
const folderBody = z.object({ folder: z.string().min(1).max(1024) }).strict()
const renameBody = folderBody.extend({ to: z.string().min(1).max(1024) }).strict()

function folderIn(access: SpaceAccess, value: unknown): string {
  const folder = access.folder(value)

  if (folder === null) throw new AppError(400, 'storage_invalid_folder', 'Invalid folder')

  return folder
}

function writable(access: SpaceAccess): SpaceAccess {
  if (!access.write) throw new AppError(403, 'storage_read_only', 'You can only view these files')

  return access
}

/** A folder that can be made, renamed or deleted: never the top, nor a Bot's fixed folders. */
function ownFolder(access: SpaceAccess, value: string): string {
  const folder = folderIn(access, value)

  if (access.space.kind === 'bot' && !folder.includes('/'))
    throw new AppError(400, 'storage_invalid_folder', 'Invalid folder')

  return folder
}

// Protect the folder itself; permissions for its files are independent.
function mutableFolder(access: SpaceAccess, value: string) {
  const folder = ownFolder(access, value)
  const { space } = access

  if (space.kind === 'bot' || systemFolders(space).includes(folder))
    throw new AppError(403, 'storage_read_only', 'This folder is locked')

  return folder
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

    const space = trash ? access.space : await seedDefaultFolders(access.space, c)

    return c.json({
      ...(await listFiles(space, folder, trash)),
      canWrite: access.write,
      ...(!trash && !folder ? { lockedFolders: systemFolders(space) } : {}),
      fileLinks: true,
    })
  })

  app.post(`${base}/folders`, async (c) => {
    const { access } = await enter(c)
    const { folder } = parsed(folderBody, await json(c))
    const made = await createFolder(writable(access).space, ownFolder(access, folder)).catch(failed)

    return c.json(made, made.created ? 201 : 200)
  })

  // Both reach the documents in the folder, which only a person signed in to the app may change.
  app.patch(`${base}/folders`, async (c) => {
    personOnly(c)
    const { access } = await enter(c)
    const { folder, to } = parsed(renameBody, await json(c))

    return c.json(
      await renameFolder(
        writable(access),
        mutableFolder(access, folder),
        ownFolder(access, to),
      ).catch(failed),
    )
  })

  app.delete(`${base}/folders`, async (c) => {
    personOnly(c)
    const { ctx, access } = await enter(c)
    const folder = mutableFolder(writable(access), c.req.query('folder') ?? '')

    if (!folder) throw new AppError(400, 'storage_invalid_folder', 'Invalid folder')

    return c.json(await deleteFolder(ctx, access, folder).catch(failed))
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

  // An internal link resolves by ID, even after a move. No object URL or download ticket.
  app.get(`${base}/files/:fileId`, async (c) => {
    personOnly(c)
    const { access } = await enter(c)
    const found = await file(access, c)

    if (found.trashedAt) throw new AppError(404, 'not_found', 'File not found')

    c.header('Cache-Control', 'private, no-store')

    return c.json(publicFile(found))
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
    const before = await file(writable(access), c)
    const moved = await moveFile(ctx, before, {
      ...(body.folder === undefined ? {} : { folder: folderIn(access, body.folder) }),
      ...(body.name === undefined ? {} : { name: nameOf(body.name) }),
    }).catch(failed)

    if (moved.folder !== before.folder) await keepFolder(access.space, before.folder)

    return c.json({ file: publicFile(moved) })
  })

  app.post(`${base}/files/:fileId/copy`, async (c) => {
    const { ctx, access } = await enter(c)
    const { folder } = parsed(copyBody, await json(c))
    const original = await file(writable(access), c)
    const copy = await copyFile(
      ctx,
      access.space,
      original,
      folder === undefined ? original.folder : folderIn(access, folder),
      access.userId,
    ).catch(failed)

    return c.json({ file: publicFile(copy) }, 201)
  })

  app.post(`${base}/files/:fileId/trash`, async (c) => {
    const { ctx, access } = await enter(c)

    const trashed = await trashFile(ctx, await file(writable(access), c)).catch(failed)

    await keepFolder(access.space, trashed.folder)

    return c.json({ file: publicFile(trashed) })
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
