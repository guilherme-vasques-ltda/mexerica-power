// Corrections of a deliverable (MEP-2646), on the deliverables router, which already keeps it to
// people. Mounted before the item routes, so `corrections` never reads as an id.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { PROJECT_ID } from '../../schema'
import { DELIVERABLE_ID } from '../schema'

import { confirmSchema, createCorrectionSchema, reopenSchema, suggestSchema } from './schema'
import {
  countOpen,
  decideCorrection,
  readCorrections,
  reportCorrection,
  suggestCorrection,
} from './service'

import type { ProjectActor } from '../../service'
import type { DeliverableDeps } from '../service'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const id = z.string().regex(DELIVERABLE_ID)
const projectId = z.string().regex(PROJECT_ID)
const project = zv('param', z.object({ projectId }))
const place = zv('param', z.object({ projectId, deliverableId: id }))
const one = zv('param', z.object({ projectId, deliverableId: id, correctionId: id }))
const base = '/:projectId/:deliverableId/corrections'

export function createCorrectionRoutes(
  deps: DeliverableDeps,
  enabled: (teamId: string) => boolean,
) {
  const app = new Hono<Env>()
  const actor = (c: Context<Env>): ProjectActor => {
    const teamId = c.get('teamId')

    if (!enabled(teamId)) throw new AppError(404, 'not_found', 'Not found')

    return { teamId, userId: c.get('userId'), role: c.get('teamRole') }
  }

  app.get('/:projectId/corrections', project, async (c) =>
    c.json({ items: await countOpen(deps, actor(c), c.req.valid('param').projectId) }),
  )
  app.get(base, place, async (c) =>
    c.json(await readCorrections(deps, actor(c), c.req.valid('param'))),
  )
  app.post(base, place, zv('json', createCorrectionSchema), async (c) =>
    c.json({
      item: await reportCorrection(deps, actor(c), c.req.valid('param'), c.req.valid('json')),
    }),
  )
  app.post(`${base}/:correctionId/candidate`, one, zv('json', suggestSchema), async (c) => {
    const { correctionId, ...where } = c.req.valid('param')
    const { revision } = c.req.valid('json')

    return c.json({
      item: await suggestCorrection(deps, actor(c), where, correctionId, revision),
    })
  })
  app.post(`${base}/:correctionId/confirm`, one, zv('json', confirmSchema), async (c) => {
    const { correctionId, ...where } = c.req.valid('param')

    return c.json({
      item: await decideCorrection(deps, actor(c), where, correctionId, c.req.valid('json')),
    })
  })
  app.post(`${base}/:correctionId/reopen`, one, zv('json', reopenSchema), async (c) => {
    const { correctionId, ...where } = c.req.valid('param')

    return c.json({
      item: await decideCorrection(deps, actor(c), where, correctionId, c.req.valid('json')),
    })
  })

  return app
}
