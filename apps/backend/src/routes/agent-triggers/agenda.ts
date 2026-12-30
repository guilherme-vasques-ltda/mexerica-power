import { AppError } from '@/lib/errors'
import { chooseAgendaOffer, readAgendaOffer } from '@/mexerica/routine-agenda/offer'
import { isAgentCaller } from '@/mexerica/trigger-guard'

import { jsonObjectBody, triggerActor, withClient } from './shared'

import type { UpdateTriggerPatch } from '@/lib/agent/trigger-service/shared'
import type { AuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

export function registerAgendaRoutes(routes: Hono<{ Variables: AuthVariables }>) {
  routes.get('/routine-agenda', async (c) => {
    const actor = await triggerActor(c, c.req.query('teamId'))

    if (isAgentCaller(actor))
      throw new AppError(403, 'forbidden', 'Only the owner can review the weekly agenda')
    const targetSessionId = c.req.query('targetSessionId')
    const botId = c.req.query('botId')

    if (!targetSessionId || !botId)
      throw new AppError(400, 'invalid_request', 'Choose a conversation')

    return c.json(await readAgendaOffer({ targetSessionId, botId }, actor))
  })

  routes.post('/routine-agenda', async (c) => {
    const actor = withClient(c, await triggerActor(c, c.req.query('teamId')))

    if (isAgentCaller(actor))
      throw new AppError(403, 'forbidden', 'Only the owner can review the weekly agenda')
    const { targetSessionId, botId, action, name, timeZone, legacyInstructions } =
      await jsonObjectBody(c)

    if (
      typeof targetSessionId !== 'string' ||
      !targetSessionId ||
      typeof botId !== 'string' ||
      !botId
    )
      throw new AppError(400, 'invalid_request', 'Choose a conversation')

    if (action === 'decline')
      return c.json(await chooseAgendaOffer({ targetSessionId, botId }, actor, { action }))
    if (
      action !== 'draft' ||
      typeof name !== 'string' ||
      typeof timeZone !== 'string' ||
      typeof legacyInstructions !== 'string' ||
      legacyInstructions.length > 400
    )
      throw new AppError(400, 'invalid_request', 'Choose a weekly agenda to review')

    return c.json(
      await chooseAgendaOffer({ targetSessionId, botId }, actor, {
        action,
        name,
        timeZone,
        legacyInstructions,
      }),
    )
  })
}

export function readAgendaRevision(
  body: Record<string, unknown>,
): Pick<UpdateTriggerPatch, 'configRevision' | 'routineAgendaDecision'> {
  const { configRevision, routineAgendaDecision } = body

  if (
    configRevision !== undefined &&
    (typeof configRevision !== 'number' ||
      !Number.isSafeInteger(configRevision) ||
      configRevision < 0)
  )
    throw new AppError(400, 'invalid_request', 'Invalid configuration revision')
  if (
    routineAgendaDecision !== undefined &&
    routineAgendaDecision !== 'accept' &&
    routineAgendaDecision !== 'decline'
  )
    throw new AppError(400, 'invalid_request', 'Invalid weekly agenda decision')

  return {
    ...(configRevision === undefined ? {} : { configRevision }),
    ...(routineAgendaDecision === undefined ? {} : { routineAgendaDecision }),
  }
}
