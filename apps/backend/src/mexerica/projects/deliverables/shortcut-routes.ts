// The person's shortcuts to deliverables (MEP-2645), on the deliverables router and behind its
// checks. Mounted before the item routes, so `shortcuts` never reads as a project id.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { PROJECT_ID } from '../schema'

import { DELIVERABLE_ID } from './schema'
import { addShortcut, listShortcuts, removeShortcut } from './shortcuts'

import type { ProjectActor } from '../service'
import type { DeliverableDeps } from './service'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const target = zv(
  'param',
  z.object({
    projectId: z.string().regex(PROJECT_ID),
    deliverableId: z.string().regex(DELIVERABLE_ID),
  }),
)
const one = zv('param', z.object({ shortcutId: z.string().regex(DELIVERABLE_ID) }))

export function createShortcutRoutes(deps: DeliverableDeps, enabled: (teamId: string) => boolean) {
  const app = new Hono<Env>()
  const actor = (c: Context<Env>): ProjectActor => {
    const teamId = c.get('teamId')

    if (!enabled(teamId)) throw new AppError(404, 'not_found', 'Not found')

    return { teamId, userId: c.get('userId'), role: c.get('teamRole') }
  }

  app.get('/shortcuts', async (c) => c.json({ items: await listShortcuts(deps, actor(c)) }))
  app.delete('/shortcuts/:shortcutId', one, async (c) => {
    await removeShortcut(actor(c), c.req.valid('param').shortcutId)

    return c.body(null, 204)
  })
  app.put('/:projectId/:deliverableId/shortcut', target, async (c) => {
    const { projectId, deliverableId } = c.req.valid('param')

    return c.json({ id: await addShortcut(deps, actor(c), projectId, deliverableId) })
  })

  return app
}
