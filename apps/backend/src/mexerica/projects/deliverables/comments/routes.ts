// Comments on a deliverable (MEP-1306), under the deliverables router, which already keeps them to
// people and to its body limit. With MEXERICA_DELIVERABLE_COMMENTS off every route answers 404.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { PROJECT_ID } from '../../schema'
import { DELIVERABLE_ID } from '../schema'

import {
  COMMENT_ID,
  commentStatusSchema,
  createCommentSchema,
  listCommentsSchema,
  replySchema,
} from './schema'
import { createComment, listComments, replyToComment, setCommentStatus } from './service'

import type { ProjectActor } from '../../service'
import type { CommentDeps } from './service'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const actor = (c: Context<Env>): ProjectActor => ({
  teamId: c.get('teamId'),
  userId: c.get('userId'),
  role: c.get('teamRole'),
})
const ids = {
  projectId: z.string().regex(PROJECT_ID),
  deliverableId: z.string().regex(DELIVERABLE_ID),
}
const deliverable = zv('param', z.object(ids))
const one = zv('param', z.object({ ...ids, commentId: z.string().regex(COMMENT_ID) }))

export function createCommentRoutes(
  deps: CommentDeps,
  enabled: () => boolean = () => config.mexericaDeliverableComments,
) {
  const app = new Hono<Env>()

  app.use('/:projectId/:deliverableId/comments', async (_c, next) => {
    if (!enabled()) throw new AppError(404, 'not_found', 'Not found')
    await next()
  })
  app.use('/:projectId/:deliverableId/comments/*', async (_c, next) => {
    if (!enabled()) throw new AppError(404, 'not_found', 'Not found')
    await next()
  })

  app.get(
    '/:projectId/:deliverableId/comments',
    deliverable,
    zv('query', listCommentsSchema),
    async (c) => {
      const { projectId, deliverableId } = c.req.valid('param')

      return c.json(
        await listComments(deps, actor(c), projectId, deliverableId, c.req.valid('query').status),
      )
    },
  )
  app.post(
    '/:projectId/:deliverableId/comments',
    deliverable,
    zv('json', createCommentSchema),
    async (c) => {
      const { projectId, deliverableId } = c.req.valid('param')

      return c.json(
        {
          item: await createComment(deps, actor(c), projectId, deliverableId, c.req.valid('json')),
        },
        201,
      )
    },
  )
  app.post(
    '/:projectId/:deliverableId/comments/:commentId/replies',
    one,
    zv('json', replySchema),
    async (c) => {
      const { projectId, deliverableId, commentId } = c.req.valid('param')

      return c.json({
        item: await replyToComment(
          deps,
          actor(c),
          projectId,
          deliverableId,
          commentId,
          c.req.valid('json').body,
        ),
      })
    },
  )
  app.patch(
    '/:projectId/:deliverableId/comments/:commentId',
    one,
    zv('json', commentStatusSchema),
    async (c) => {
      const { projectId, deliverableId, commentId } = c.req.valid('param')

      return c.json({
        item: await setCommentStatus(
          deps,
          actor(c),
          projectId,
          deliverableId,
          commentId,
          c.req.valid('json').status,
        ),
      })
    },
  )

  return app
}
