// The project Wiki routes, mounted inside /teams/:teamId/mexerica-projects (MEP-2771).
import { Hono } from 'hono'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import {
  wikiBlockParamSchema,
  wikiBlockPatchSchema,
  wikiParamSchema,
  wikiSettingsSchema,
  wikiUndoSchema,
  wikiVersionParamSchema,
} from './inputs'
import { getWikiPage, queueWikiRefresh, updateWikiSettings } from './service'
import { wikiServiceDeps } from './service-access'
import { patchWikiBlock } from './service-blocks'
import { listWikiVersions, readWikiVersion, undoWikiVersion } from './service-versions'

import type { TeamAuthVariables } from '../route-env'
import type { WikiServiceDeps } from './service-access'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const actor = (c: Context<Env>) => ({
  teamId: c.get('teamId'),
  userId: c.get('userId'),
  role: c.get('teamRole'),
})
const project = zv('param', wikiParamSchema)
const block = zv('param', wikiBlockParamSchema)
const revision = zv('param', wikiVersionParamSchema)

export function createWikiRoutes(
  options: {
    enabled?: () => boolean
    deps?: WikiServiceDeps
  } = {},
) {
  const enabled = options.enabled ?? (() => config.projectWiki)
  const deps = options.deps ?? wikiServiceDeps
  const app = new Hono<Env>()

  const guard = async (c: Context<Env>, next: () => Promise<void>) => {
    c.header('Cache-Control', 'private, no-store')
    if (!enabled()) throw new AppError(404, 'not_found', 'Not found')
    if (
      c.get('agentRun') ||
      c.get('previewConversationOwnerUserId') ||
      c.get('cliToken')?.kind === 'agent'
    )
      throw new AppError(403, 'project_people_only', 'Projects are managed by people')
    await next()
  }

  app.use('/:projectId/wiki', guard)
  app.use('/:projectId/wiki/*', guard)
  app.get('/:projectId/wiki', project, async (c) =>
    c.json(await getWikiPage(actor(c), c.req.valid('param').projectId, deps)),
  )
  app.put('/:projectId/wiki/settings', project, zv('json', wikiSettingsSchema), async (c) =>
    c.json(
      await updateWikiSettings(actor(c), c.req.valid('param').projectId, c.req.valid('json'), deps),
    ),
  )
  app.post('/:projectId/wiki/refresh', project, async (c) =>
    c.json(await queueWikiRefresh(actor(c), c.req.valid('param').projectId, deps)),
  )
  app.patch(
    '/:projectId/wiki/blocks/:blockId',
    block,
    zv('json', wikiBlockPatchSchema),
    async (c) => {
      const { projectId, blockId } = c.req.valid('param')

      return c.json(await patchWikiBlock(actor(c), projectId, blockId, c.req.valid('json'), deps))
    },
  )
  app.get('/:projectId/wiki/versions', project, async (c) =>
    c.json(await listWikiVersions(actor(c), c.req.valid('param').projectId, deps)),
  )
  app.get('/:projectId/wiki/versions/:revision', revision, async (c) => {
    const params = c.req.valid('param')

    return c.json(await readWikiVersion(actor(c), params.projectId, params.revision, deps))
  })
  app.post(
    '/:projectId/wiki/versions/:revision/undo',
    revision,
    zv('json', wikiUndoSchema),
    async (c) => {
      const params = c.req.valid('param')
      const { expectedRevision } = c.req.valid('json')

      return c.json(
        await undoWikiVersion(actor(c), params.projectId, params.revision, expectedRevision, deps),
      )
    },
  )

  return app
}
