import { AppError } from '@/lib/errors'

import { listFiles } from '../bot-storage/files'
import { sharedFolder } from '../bot-storage/names'
import { storageSpaces } from '../bot-storage/store'

import { browseDocuments } from './catalog'

import type { Actor } from './access'
import type { Context, Env, Hono } from 'hono'

export function registerDriveBrowser<E extends Env>(
  app: Hono<E>,
  base: string,
  actorForRequest: (c: Context<E>) => Promise<Actor>,
) {
  const browser = `${base}/browser`

  async function existingSpace(c: Context<E>) {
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

  app.get(`${browser}/documents`, async (c) => {
    const actor = await actorForRequest(c)
    const entries = await browseDocuments(actor)

    await actorForRequest(c)

    return c.json(entries)
  })

  app.get(`${browser}/:scope/files`, async (c) => {
    const space = await existingSpace(c)
    const folder = sharedFolder(c.req.query('folder') ?? '')

    if (folder === null) throw new AppError(400, 'storage_invalid_folder', 'Invalid folder')
    const listing = space ? await listFiles(space, folder, false, true) : { files: [], folders: [] }

    await actorForRequest(c)

    return c.json({ ...listing, canWrite: false })
  })
}
