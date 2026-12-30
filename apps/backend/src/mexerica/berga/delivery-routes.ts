import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { readBergaPause } from './dispatch-pause'
import { assertMember } from './dispatch-reads'
import { bergaRequests, requestView } from './dispatch-store'
import { isBerga } from './marker'
import { createStepAdjustmentRoutes } from './step-adjustment-routes'

import type { BergaScope } from './dispatch-store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const params = z.object({ id: z.string().regex(/^[a-f0-9]{64}$/u) })
const query = z.object({ origin: z.string().regex(/^[\w.:-]{1,128}$/u) }).strict()

export async function readDeliveryRequest(scope: BergaScope, id: string, originSessionId: string) {
  const origin = await getConversationBySessionId(originSessionId)

  if (!isBerga(origin) || origin?.teamId !== scope.teamId || origin.userId !== scope.userId)
    return undefined
  await assertMember(scope)
  const doc = await bergaRequests().findOne({
    ...scope,
    _id: id,
    originSessionId,
    originChannelId: { $exists: false },
    'steps.delivery.id': { $exists: true },
  })

  return doc && requestView(doc)
}

/** A receipt from the private chat can read this exact request, even after it leaves the Tower's recent list. */
export function createRequestDetailsRoutes(canResume: boolean, canPause: boolean) {
  return new Hono<{ Variables: TeamAuthVariables }>()
    .route('/', createStepAdjustmentRoutes())
    .get('/requests/:id', zv('param', params), zv('query', query), async (c) => {
      if (!config.mexericaBergaDeliveryGroups) return c.notFound()
      const scope = { userId: c.get('userId'), teamId: c.get('teamId') }
      const id = c.req.valid('param').id
      const request = await readDeliveryRequest(scope, id, c.req.valid('query').origin)

      if (!request) throw new AppError(404, 'berga_request_not_found', 'No such Berga request.')
      const pause = canResume && request.canStop ? await readBergaPause(scope, id) : undefined

      return c.json({
        ...request,
        ...(pause && (canPause || pause.state !== 'running') ? { pause } : {}),
      })
    })
}
