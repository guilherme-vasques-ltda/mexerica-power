import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { teamAccess } from '../bot-storage/access'
import { ensureSpace } from '../bot-storage/files'
import { failed, personOnly } from '../bot-storage/http'
import { sharedFolder } from '../bot-storage/names'
import { languageOf } from '../drive/default-folders'

import { makeProjectFolder } from './drive-folder'
import ROOT from './drive-folder-root.json'
import { PROJECT_ID } from './schema'
import { serializeProject } from './service'

import type { SpaceAccess } from '../bot-storage/access'
import type { TeamAuthVariables } from './route-env'
import type { ProjectActor } from './service'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const project = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID) }))

/** The person's own Drive in this team. */
async function personalAccess({ teamId, userId }: ProjectActor): Promise<SpaceAccess> {
  const space = await ensureSpace({ teamId, kind: 'personal', ref: userId, payerUserId: userId })

  return { userId, space, write: true, purge: true, folder: sharedFolder, top: '' }
}

export function createDriveFolderRoutes(
  actor: (context: Context<Env>) => ProjectActor,
  on: () => boolean,
) {
  const app = new Hono<Env>()

  app.post('/:projectId/drive-folder', project, async (c) => {
    if (!on()) throw new AppError(404, 'not_found', 'Not found')
    personOnly(c)
    const who = actor(c)
    const saved = await makeProjectFolder(
      who,
      c.req.valid('param').projectId,
      ROOT[await languageOf(who.userId, c)],
      (kind) =>
        kind === 'team'
          ? teamAccess(c as unknown as Parameters<typeof teamAccess>[0])
          : personalAccess(who),
    ).catch(failed)

    return c.json(serializeProject(saved, who), 201)
  })

  return app
}
