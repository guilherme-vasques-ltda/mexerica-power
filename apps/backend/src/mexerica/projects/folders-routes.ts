// The Folders section of a project (MEP-1314): each person reads and reports only their own
// computers, for a project they see, while the operator keeps project management on.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { DEVICE_REF, folderReportSchema, forgetFolder, readFolders, reportFolders } from './folders'
import { PROJECT_ID } from './schema'
import { readProject } from './service'

import type { ProjectDeps } from './service'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const project = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID) }))
const device = zv(
  'param',
  z.object({ projectId: z.string().regex(PROJECT_ID), device: z.string().regex(DEVICE_REF) }),
)

export function createFolderRoutes(live: ProjectDeps, on: () => boolean) {
  const foldersOnly = async (_c: Context<Env>, next: () => Promise<void>) => {
    if (!on()) throw new AppError(404, 'not_found', 'Not found')
    await next()
  }
  const owned = async (c: Context<Env>, projectId: string) => {
    const who = { teamId: c.get('teamId'), userId: c.get('userId'), role: c.get('teamRole') }
    const doc = await readProject(live, who, projectId)

    return { owner: { teamId: who.teamId, userId: who.userId, projectId }, doc }
  }
  const app = new Hono<Env>()

  app.get('/:projectId/folders', foldersOnly, project, async (c) => {
    const { owner, doc } = await owned(c, c.req.valid('param').projectId)

    return c.json({ computers: await readFolders(owner, doc) })
  })
  app.put(
    '/:projectId/folders/:device',
    foldersOnly,
    device,
    zv('json', folderReportSchema),
    async (c) => {
      const params = c.req.valid('param')
      const { owner, doc } = await owned(c, params.projectId)

      return c.json(await reportFolders(owner, doc, params.device, c.req.valid('json')))
    },
  )
  app.delete('/:projectId/folders/:device', foldersOnly, device, async (c) => {
    const params = c.req.valid('param')
    const { owner } = await owned(c, params.projectId)

    await forgetFolder(owner, params.device)

    return c.body(null, 204)
  })

  return app
}
