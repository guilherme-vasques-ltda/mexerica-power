import { Hono } from 'hono'
import { z } from 'zod'

import { zv } from '@/lib/validate'

import { decisionProposal } from './decision'
import { prepareDecision } from './decision-preview'
import { decisionView, listDecisions, unavailableDecision } from './decision-store'
import { PROJECT_ID } from './schema'

import type { TeamAuthVariables } from './route-env'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const projectId = z.string().regex(PROJECT_ID)
const project = zv('param', z.object({ projectId }))
const decision = zv('param', z.object({ projectId, decisionId: projectId }))
const actor = (c: Context<Env>) => ({ teamId: c.get('teamId'), userId: c.get('userId') })

export function createDecisionRoutes(read: () => boolean, writes: () => boolean) {
  const app = new Hono<Env>()
  const readOnly = async (c: Context<Env>, next: () => Promise<void>) => {
    if (!read() || !c.get('sessionId') || c.get('cliToken')) return unavailableDecision()
    await next()
  }

  app.get('/:projectId/decisions', readOnly, project, async (c) =>
    c.json({ items: await listDecisions(actor(c), c.req.valid('param').projectId) }),
  )
  app.get('/:projectId/decisions/:decisionId', readOnly, decision, async (c) => {
    const { projectId, decisionId } = c.req.valid('param')

    return c.json(
      await decisionView(actor(c), projectId, decisionId, c.req.query('history') === 'true'),
    )
  })
  app.post(
    '/:projectId/decisions/preview',
    readOnly,
    project,
    zv('json', decisionProposal),
    async (c) =>
      c.json(
        await prepareDecision(
          actor(c),
          c.req.valid('param').projectId,
          c.req.valid('json'),
          writes,
        ),
      ),
  )
  app.post(
    '/:projectId/decisions/confirm',
    readOnly,
    project,
    zv('json', z.object({ proposal: decisionProposal, receipt: z.string().max(128) }).strict()),
    async (c) => {
      const { proposal, receipt } = c.req.valid('json')
      const result = await prepareDecision(
        actor(c),
        c.req.valid('param').projectId,
        proposal,
        writes,
        receipt,
      )

      return c.json(result, result.status === 'preview' ? 409 : 200)
    },
  )

  return app
}
