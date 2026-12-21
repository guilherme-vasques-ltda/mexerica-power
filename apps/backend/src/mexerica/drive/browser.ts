import { AppError } from '@/lib/errors'

import { fileInSpace, listFiles } from '../bot-storage/files'
import { failed } from '../bot-storage/http'
import { sharedFolder } from '../bot-storage/names'
import { storageSpaces } from '../bot-storage/store'
import { objectUrl, signStorageTicket } from '../bot-storage/ticket'

import type { Actor } from './access'
import type { AuthVariables } from '@/middleware/auth'
import type { Context, Hono } from 'hono'

type Env = { Variables: AuthVariables }
type DriveContext = Context<Env>

export function registerDriveBrowser(
  app: Hono<Env>,
  base: string,
  actorForRequest: (c: DriveContext) => Promise<Actor>,
) {
  const browser = `${base}/browser`

  async function existingSpace(c: DriveContext) {
    const { userId, teamId } = await actorForRequest(c)
    const scope = c.req.param('scope')

    if (scope !== 'personal' && scope !== 'team')
      throw new AppError(404, 'not_found', 'Drive location not found')

    return storageSpaces().findOne({
      teamId,
      kind: scope,
      ref: scope === 'personal' ? userId : teamId,
    })
  }

  app.get(browser, async (c) => {
    await actorForRequest(c)

    return c.json({ available: true })
  })

  app.get(`${browser}/:scope/files`, async (c) => {
    const space = await existingSpace(c)
    const folder = sharedFolder(c.req.query('folder') ?? '')

    if (folder === null) throw new AppError(400, 'storage_invalid_folder', 'Invalid folder')
    const listing = space ? await listFiles(space, folder, false, true) : { files: [], folders: [] }

    return c.json({ ...listing, canWrite: false })
  })

  app.get(`${browser}/:scope/files/:fileId/download`, async (c) => {
    const space = await existingSpace(c)

    if (!space) throw new AppError(404, 'not_found', 'File not found')
    const file = await fileInSpace(space, c.req.param('fileId')).catch(failed)

    if (file.state !== 'ready' || file.trashedAt)
      throw new AppError(404, 'not_found', 'File not found')
    const { ticket, expiresAt } = signStorageTicket(file._id, 'get')

    return c.json({ url: objectUrl(ticket), expiresAt: expiresAt.toISOString() })
  })
}
