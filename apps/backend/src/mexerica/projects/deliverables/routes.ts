// Project deliverables (MEP-1296), mounted at /teams/:teamId/mexerica-project-deliverables. Its
// own router: a deliverable holds up to 200 KB of text, past the projects router's 64 KB limit.
// People only, like projects; with MEXERICA_PROJECT_DELIVERABLES off every route answers 404.
// Their comments (MEP-1306), versions and trash (MEP-1307) ride on the same router.
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { deliveryCheckRoutes } from '../agreements/routes'
import { PROJECT_ID } from '../schema'
import { mongoProjectStore } from '../store'

import { deliverableCorrectionsOn, deliverableShortcutsOn } from './availability'
import { createCommentRoutes } from './comments/routes'
import { createCorrectionRoutes } from './corrections/routes'
import { createHistoryRoutes } from './history-routes'
import { mongoCommentStore } from './comments/store'
import { createShortcutRoutes } from './shortcut-routes'

import {
  DELIVERABLE_ID,
  createDeliverableSchema,
  listDeliverablesSchema,
  updateDeliverableSchema,
} from './schema'
import {
  createDeliverable,
  deleteDeliverable,
  listDeliverables,
  readDeliverable,
  updateDeliverable,
} from './service'
import { mongoDeliverableStore } from './store'

import type { ProjectActor } from '../service'
import type { DeliverableDeps } from './service'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

/** Room for 200 KB of Markdown and the JSON around it. */
const BODY_LIMIT = 256 * 1024

const actor = (c: Context<Env>): ProjectActor => ({
  teamId: c.get('teamId'),
  userId: c.get('userId'),
  role: c.get('teamRole'),
})
const project = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID) }))
const one = zv(
  'param',
  z.object({
    projectId: z.string().regex(PROJECT_ID),
    deliverableId: z.string().regex(DELIVERABLE_ID),
  }),
)
const removal = zv(
  'query',
  z.object({ expectedRevision: z.string().regex(/^[1-9]\d{0,8}$/u) }).strict(),
)

export function createDeliverableRoutes(
  deps: Partial<DeliverableDeps> & {
    enabled?: () => boolean
    comments?: () => boolean
    shortcuts?: (teamId: string) => boolean
    corrections?: (teamId: string) => boolean
  } = {},
) {
  const live: DeliverableDeps = {
    projects: deps.projects ?? mongoProjectStore,
    store: deps.store ?? mongoDeliverableStore,
    now: deps.now ?? (() => new Date()),
  }
  const enabled = deps.enabled ?? (() => config.mexericaProjectDeliverables)
  const app = new Hono<Env>()

  app.use('*', async (c, next) => {
    if (!enabled()) throw new AppError(404, 'not_found', 'Not found')
    c.header('Cache-Control', 'private, no-store')
    if (
      c.get('agentRun') ||
      c.get('previewConversationOwnerUserId') ||
      c.get('cliToken')?.kind === 'agent'
    )
      throw new AppError(403, 'project_people_only', 'Projects are managed by people')
    await next()
  })
  app.use(
    '*',
    bodyLimit({
      maxSize: BODY_LIMIT,
      onError: () => {
        throw new AppError(413, 'payload_too_large', 'The deliverable is too large')
      },
    }),
  )

  app.route('/', createShortcutRoutes(live, deps.shortcuts ?? deliverableShortcutsOn))
  app.route('/', createCorrectionRoutes(live, deps.corrections ?? deliverableCorrectionsOn))
  app.route('/', createHistoryRoutes(live))
  app.route(
    '/',
    deliveryCheckRoutes(live, () => config.projectNotes),
  )
  app.get('/:projectId', project, zv('query', listDeliverablesSchema), async (c) =>
    c.json({
      items: await listDeliverables(
        live,
        actor(c),
        c.req.valid('param').projectId,
        c.req.valid('query'),
      ),
    }),
  )
  app.post('/:projectId', project, zv('json', createDeliverableSchema), async (c) =>
    c.json(
      {
        item: await createDeliverable(
          live,
          actor(c),
          c.req.valid('param').projectId,
          c.req.valid('json'),
        ),
      },
      201,
    ),
  )
  app.get('/:projectId/:deliverableId', one, async (c) => {
    const { projectId, deliverableId } = c.req.valid('param')

    return c.json({ item: await readDeliverable(live, actor(c), projectId, deliverableId) })
  })
  app.patch('/:projectId/:deliverableId', one, zv('json', updateDeliverableSchema), async (c) => {
    const { projectId, deliverableId } = c.req.valid('param')

    return c.json({
      item: await updateDeliverable(live, actor(c), projectId, deliverableId, c.req.valid('json')),
    })
  })
  app.delete('/:projectId/:deliverableId', one, removal, async (c) => {
    const { projectId, deliverableId } = c.req.valid('param')

    await deleteDeliverable(
      live,
      actor(c),
      projectId,
      deliverableId,
      Number(c.req.valid('query').expectedRevision),
    )

    return c.body(null, 204)
  })
  app.route(
    '/',
    createCommentRoutes(
      {
        projects: live.projects,
        deliverables: live.store,
        comments: mongoCommentStore,
        now: live.now,
      },
      deps.comments,
    ),
  )

  return app
}
