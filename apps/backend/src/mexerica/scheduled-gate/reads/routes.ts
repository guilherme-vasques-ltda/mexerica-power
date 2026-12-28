// Mexerica (MEP-1574, slice 7): the Trigger editor's "Check before waking" by reads, mounted by the
// apps' home at /teams/:teamId/mexerica-home/trigger-gate-reads: the last result and pause reason, and
// a dry test. Only the Trigger's owner may read the status, and only as a person may test; a test never wakes the Bot, never
// writes the state and never counts an error.
import { Hono } from 'hono'

import { config } from '@/config'
import { getTrigger } from '@/lib/agent/trigger-service'
import { AppError } from '@/lib/errors'
import { agentCallerOf } from '@/mexerica/trigger-guard'

import { privatePeopleDestination } from './destination'
import { testReadsGate } from './dry-run'
import { liveReadsDeps } from './runner'
import { gateStateKey, mongoGateStateStore } from './state'
import { parseReadsGateBody } from './validate'

export function createGateReadsRoutes() {
  const app = new Hono<{ Variables: { userId: string; teamId: string } }>()
  const actorOf = (c: { get: (key: 'userId' | 'teamId') => string }) => ({
    userId: c.get('userId'),
    teamId: c.get('teamId'),
  })

  app.get('/:triggerId', async (c) => {
    const triggerId = c.req.param('triggerId')
    const trigger = await getTrigger(triggerId, actorOf(c))

    if (trigger.userId !== c.get('userId'))
      throw new AppError(403, 'trigger_access_denied', 'Only the owner can see this check')
    const row = await mongoGateStateStore.load(gateStateKey('trigger', triggerId))

    return c.json({
      enabled: config.mexericaGateReads.enabled,
      hasGate: trigger.scheduledGate?.kind === 'reads',
      lastResult: row?.lastResult
        ? {
            at: row.lastResult.at.toISOString(),
            decision: row.lastResult.decision,
            reason: row.lastResult.reason,
            errored: row.lastResult.errored === true,
          }
        : null,
      pausedAt: row?.pausedAt?.toISOString() ?? null,
    })
  })

  app.post('/:triggerId/test', async (c) => {
    const triggerId = c.req.param('triggerId')
    const actor = actorOf(c)
    const trigger = await getTrigger(triggerId, actor)

    if (agentCallerOf(c as never).agentCaller || trigger.userId !== actor.userId || !trigger.teamId)
      throw new AppError(403, 'trigger_access_denied', 'Only the owner can test this check')
    let body: unknown

    try {
      body = await c.req.json()
    } catch {
      throw new AppError(400, 'invalid_request', 'Body must be valid JSON')
    }
    const raw = (body as { scheduledGate?: unknown } | null)?.scheduledGate ?? trigger.scheduledGate

    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      throw new AppError(400, 'invalid_scheduled_gate', 'scheduledGate is required')
    const gate = parseReadsGateBody(raw as Record<string, unknown>)

    const people = gate.steps.some((step) => step.op === 'people_date')
    const allowed = async () =>
      trigger.triggerType === 'cron' &&
      (await privatePeopleDestination(actor.userId, trigger.teamId!, trigger.targetSessionId))

    if (people && !(await allowed()))
      throw new AppError(403, 'gate_reads_destination_shared', 'Private task required')
    const result = await testReadsGate({
      timeZone: trigger.timeZone,
      gate,
      userId: actor.userId,
      teamId: trigger.teamId,
      source: { source: 'trigger', sourceId: triggerId },
      enabled: config.mexericaGateReads.enabled,
      deps: liveReadsDeps(),
    })

    if (people && !(await allowed()))
      throw new AppError(403, 'gate_reads_destination_shared', 'Private task required')

    return c.json(result)
  })

  return app
}
