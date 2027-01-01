// The Folders section of a project (MEP-1314): each person reads and reports only their own
// computers, for a project they see, while the operator keeps project management on.
import { Hono } from 'hono'
import { z } from 'zod'

import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { reservedFoldersOn } from '../reserved-bots/folders'

import { DEVICE_REF, folderReportSchema, forgetFolder, readFolders, reportFolders } from './folders'
import { PROJECT_ID } from './schema'
import { readProject } from './service'

import type { ProjectDeps } from './service'
import type { TeamAuthVariables } from './route-env'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const project = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID) }))
const device = zv(
  'param',
  z.object({ projectId: z.string().regex(PROJECT_ID), device: z.string().regex(DEVICE_REF) }),
)

const computer = zv(
  'param',
  z.object({
    projectId: z.string().regex(PROJECT_ID),
    deviceId: z.string().regex(/^[A-Za-z0-9-]{1,128}$/u),
  }),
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
  // Asked by the app before it links a folder by itself: only its person, signed in, in a project of
  // theirs alone, about a computer of theirs.
  app.get('/:projectId/reserved-folders/:deviceId', foldersOnly, computer, async (c) => {
    const { projectId, deviceId } = c.req.valid('param')

    if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun'))
      throw new AppError(404, 'not_found', 'Not found')
    const { owner, doc } = await owned(c, projectId)

    if (doc.visibility !== 'private' || doc.createdBy !== owner.userId)
      throw new AppError(404, 'not_found', 'Not found')
    const runtimeId = localRuntimeId({ userId: owner.userId, deviceId, provider: 'claude-code' })

    return c.json({ apart: await reservedFoldersOn(owner.teamId, runtimeId) })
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
