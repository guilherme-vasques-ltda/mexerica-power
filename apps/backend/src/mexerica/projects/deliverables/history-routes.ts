// The history and the trash of a project's deliverables (MEP-1307), on the deliverables router
// and behind its checks. Mounted before the item routes, so `trash` never reads as an id.
import { Hono } from 'hono'
import { z } from 'zod'

import { zv } from '@/lib/validate'

import { PROJECT_ID } from '../schema'

import {
  approvedVersions,
  decideApproval,
  listDeliverableVersions,
  listTrash,
  purgeFromTrash,
  readDeliverableVersion,
  restoreDeliverableVersion,
  restoreFromTrash,
} from './history-service'
import { DELIVERABLE_ID, restoreVersionSchema } from './schema'

import type { ProjectActor } from '../service'
import type { DeliverableDeps } from './service'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const actor = (c: Context<Env>): ProjectActor => ({
  teamId: c.get('teamId'),
  userId: c.get('userId'),
  role: c.get('teamRole'),
})
const projectId = z.string().regex(PROJECT_ID)
const deliverableId = z.string().regex(DELIVERABLE_ID)
const revision = z
  .string()
  .regex(/^[1-9]\d{0,8}$/u)
  .transform(Number)
const project = zv('param', z.object({ projectId }))
const one = zv('param', z.object({ projectId, deliverableId }))
const version = zv('param', z.object({ projectId, deliverableId, revision }))

export function createHistoryRoutes(deps: DeliverableDeps) {
  const app = new Hono<Env>()

  app.get('/:projectId/approvals', project, async (c) =>
    c.json({ items: await approvedVersions(deps, actor(c), c.req.valid('param').projectId) }),
  )
  app.post(
    '/:projectId/:deliverableId/versions/:revision/approval',
    version,
    zv('json', z.object({ expectedApproval: z.string().uuid().nullable() }).strict()),
    async (c) => {
      const { projectId: id, deliverableId: item, revision: at } = c.req.valid('param')

      await decideApproval(deps, actor(c), id, item, at, c.req.valid('json').expectedApproval)

      return c.json({ ok: true })
    },
  )
  app.get('/:projectId/trash', project, async (c) =>
    c.json({ items: await listTrash(deps, actor(c), c.req.valid('param').projectId) }),
  )
  app.post('/:projectId/trash/:deliverableId/restore', one, async (c) => {
    const { projectId: id, deliverableId: item } = c.req.valid('param')

    return c.json({ item: await restoreFromTrash(deps, actor(c), id, item) })
  })
  app.delete('/:projectId/trash/:deliverableId', one, async (c) => {
    const { projectId: id, deliverableId: item } = c.req.valid('param')

    await purgeFromTrash(deps, actor(c), id, item)

    return c.body(null, 204)
  })
  app.get('/:projectId/:deliverableId/versions', one, async (c) => {
    const { projectId: id, deliverableId: item } = c.req.valid('param')

    return c.json({ items: await listDeliverableVersions(deps, actor(c), id, item) })
  })
  app.get('/:projectId/:deliverableId/versions/:revision', version, async (c) => {
    const { projectId: id, deliverableId: item, revision: at } = c.req.valid('param')

    return c.json({ item: await readDeliverableVersion(deps, actor(c), id, item, at) })
  })
  app.post(
    '/:projectId/:deliverableId/versions/:revision/restore',
    version,
    zv('json', restoreVersionSchema),
    async (c) => {
      const { projectId: id, deliverableId: item, revision: at } = c.req.valid('param')
      const { expectedRevision } = c.req.valid('json')

      return c.json({
        item: await restoreDeliverableVersion(deps, actor(c), id, item, at, expectedRevision),
      })
    },
  )

  return app
}
