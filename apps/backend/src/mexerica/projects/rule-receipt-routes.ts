import { Hono } from 'hono'

import { AppError } from '@/lib/errors'

import { firstRuleReceipt, projectRulePreview } from './rule-receipt'
import { PROJECT_ID } from './schema'

import type { TeamAuthVariables } from './route-env'
import type { ProjectActor } from './service'
import type { ProjectStore } from './store'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

export function ruleReceiptRoutes(
  store: ProjectStore,
  actor: (context: Context<Env>) => ProjectActor,
  enabled: () => boolean,
) {
  const app = new Hono<Env>()

  const projectId = (c: Context<Env>) => {
    const id = c.req.param('projectId')

    if (!enabled() || !id || !PROJECT_ID.test(id))
      throw new AppError(404, 'project_not_found', 'Project not found')

    return id
  }

  app.get('/preview', async (c) =>
    c.json(await projectRulePreview(store, actor(c), projectId(c))),
  )
  app.get('/included/:sessionId', async (c) => {
    const { sessionId } = c.req.param()

    if (!/^[\w.:-]{1,128}$/u.test(sessionId))
      throw new AppError(404, 'project_not_found', 'Project not found')

    return c.json(await firstRuleReceipt(store, actor(c), projectId(c), sessionId))
  })

  return app
}
