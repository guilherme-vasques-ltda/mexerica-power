// Automations by place (MEP-1912), mounted by the apps' home at
// /teams/:teamId/mexerica-home/place-automations. The iPhone tells which automation a border was
// crossed for, and which way. Only its owner's own app may, for an automation of this team.
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { fireTrigger } from '@/lib/agent/trigger-executor'
import { TRIGGER_PAUSED } from '@/lib/agent/trigger-executor-authorization'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'
import { zv } from '@/lib/validate'
import { agentCallerOf } from '@/mexerica/trigger-guard'
import { claimRunNow, parseRunRequestId, releaseRunNow } from '@/mexerica/trigger-run-now'

import { PLACE_EVENTS } from './place'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const param = z.object({ triggerId: z.string().regex(/^[a-f\d]{24}$/u) })
/** Strict: a place's name or whereabouts sent by mistake is refused, never logged or kept. */
const crossing = z.object({ requestId: z.string(), event: z.enum(PLACE_EVENTS) }).strict()

export function createPlaceAutomationRoutes(fire: typeof fireTrigger = fireTrigger) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  // Before anything is read: a Bot, a CLI or a token without a sign-in finds no route here.
  app.use('*', async (c, next) => {
    if (!c.get('sessionId') || c.get('cliToken') || agentCallerOf(c as never).agentCaller)
      throw new AppError(404, 'not_found', 'Automation not found')
    await next()
  })

  /**
   * `started` false is final and the iPhone drops the notice; an error may be tried again with the
   * same `requestId`, which starts it once however many times it arrives.
   */
  app.post('/:triggerId/crossings', zv('param', param), zv('json', crossing), async (c) => {
    const { triggerId } = c.req.valid('param')
    const { event, ...body } = c.req.valid('json')
    const requestId = parseRunRequestId(body.requestId)!
    const trigger = await agentTriggers().findOne({
      _id: new ObjectId(triggerId),
      teamId: c.get('teamId'),
      userId: c.get('userId'),
      triggerType: 'place',
    })

    if (!trigger) throw new AppError(404, 'not_found', 'Automation not found')
    if (!trigger.enabled || (trigger.expiresAt && trigger.expiresAt <= new Date()))
      return c.json({ started: false, reason: 'paused' })
    if (trigger.place?.event !== event) return c.json({ started: false, reason: 'other_event' })
    if (!(await claimRunNow(trigger._id, requestId)))
      return c.json({ started: true, duplicate: true })
    const failed = (error: unknown) => {
      logError('mexerica.place_automation.failed', error, { trigger_id: triggerId })
    }

    try {
      const { run } = await fire(trigger, undefined, { runKind: 'place', fireId: requestId })

      void run.catch(failed)
    } catch (error) {
      if (error instanceof AppError && TRIGGER_PAUSED.has(error.code))
        return c.json({ started: false, reason: 'paused' })
      await releaseRunNow(trigger._id, requestId).catch(failed)
      throw error
    }
    logEvent('info', 'mexerica.place_automation.started', { trigger_id: triggerId, event })

    return c.json({ started: true })
  })

  return app
}
