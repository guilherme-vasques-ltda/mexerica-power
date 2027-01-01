import { Hono } from 'hono'
import { z } from 'zod'

import { zv } from '@/lib/validate'

import { normalizeAutopilotScope } from '../autopilot-settings-policy'

import { controlCouncil } from './controls'
import { addCouncilObservation, openCouncilReview } from './evidence'
import { dismissCouncilOffer, prepareCouncilOffer, readCouncilOffer } from './invites'
import {
  confirmCouncil,
  getCouncil,
  listCouncils,
  previewCouncil,
  readCouncilSettings,
  reviseCouncil,
  updateCouncilSettings,
} from './service'
import {
  councilConfirmation,
  councilCriterion,
  councilDraft,
  councilId,
  councilInvite,
  councilObservation,
  councilRevision,
  councilVersion,
  inviteTarget,
} from './types'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }
const scope = (c: Context<Env>) =>
  normalizeAutopilotScope({ teamId: c.get('teamId'), userId: c.get('userId') })
const id = zv('param', z.object({ id: councilId }))
const version = z.object({ version: councilVersion }).strict()
const settings = z.object({ enabled: z.boolean(), stopOpen: z.boolean().optional() }).strict()

export function createCouncilRoutes() {
  const app = new Hono<Env>()

  app.get(
    '/',
    zv('query', z.object({ originSessionId: councilId.optional() }).strict()),
    async (c) => c.json(await listCouncils(scope(c), c.req.valid('query').originSessionId)),
  )
  app.post('/', zv('json', councilConfirmation), async (c) =>
    c.json(await confirmCouncil(scope(c), c.req.valid('json'))),
  )
  app.post('/preview', zv('json', councilDraft), async (c) =>
    c.json(await previewCouncil(scope(c), c.req.valid('json'))),
  )
  app.get('/settings', async (c) => c.json(await readCouncilSettings(scope(c))))
  app.put('/settings', zv('json', settings), async (c) => {
    const { enabled, stopOpen } = c.req.valid('json')

    return c.json(await updateCouncilSettings(scope(c), enabled, stopOpen))
  })
  app.get('/offer', zv('query', inviteTarget), async (c) =>
    c.json(await readCouncilOffer(scope(c), c.req.valid('query'))),
  )
  app.post(
    '/offer/prepare',
    zv('json', councilInvite.extend({ locale: councilDraft.shape.locale })),
    async (c) => {
      const { locale, ...invite } = c.req.valid('json')
      const owner = scope(c)

      return c.json(await previewCouncil(owner, await prepareCouncilOffer(owner, invite, locale)))
    },
  )
  app.post('/offer/dismiss', zv('json', councilInvite), async (c) =>
    c.json(await dismissCouncilOffer(scope(c), c.req.valid('json'))),
  )
  app.get(
    '/:id',
    id,
    zv('query', z.object({ version: z.coerce.number().pipe(councilVersion).optional() }).strict()),
    async (c) =>
      c.json(await getCouncil(scope(c), c.req.valid('param').id, c.req.valid('query').version)),
  )
  for (const action of ['pause', 'resume', 'stop', 'finish'] as const) {
    app.post(`/:id/${action}`, id, zv('json', version), async (c) =>
      c.json(
        await controlCouncil(
          scope(c),
          c.req.valid('param').id,
          c.req.valid('json').version,
          action,
        ),
      ),
    )
  }
  app.post('/:id/revise', id, zv('json', councilRevision), async (c) => {
    const { version: current, ...draft } = c.req.valid('json')

    return c.json(await reviseCouncil(scope(c), c.req.valid('param').id, current, draft))
  })
  app.post(
    '/:id/review',
    id,
    zv('json', version.extend({ criterion: councilCriterion })),
    async (c) => {
      const { version: current, criterion } = c.req.valid('json')

      return c.json(await openCouncilReview(scope(c), c.req.valid('param').id, current, criterion))
    },
  )
  app.post(
    '/:id/evidence',
    id,
    zv('json', version.extend({ observation: councilObservation })),
    async (c) => {
      const { version: current, observation } = c.req.valid('json')

      return c.json(
        await addCouncilObservation(scope(c), c.req.valid('param').id, current, observation),
      )
    },
  )

  return app
}
