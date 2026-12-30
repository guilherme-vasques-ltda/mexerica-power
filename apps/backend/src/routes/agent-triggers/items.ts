// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  createTrigger,
  deleteTrigger,
  getTrigger,
  rotateTriggerSecret,
  testFireTrigger,
  updateTrigger,
} from '@/lib/agent/trigger-service'
import { getTriggerUsage } from '@/lib/agent/trigger-usage'
import { CRON_TIME_ZONE, nextCronRuns } from '@/lib/cron'
import { AppError } from '@/lib/errors'
import { assertHumanCopy, copyAutomation } from '@/mexerica/automation-copy/service'
import { registerTriggerItemJobRoutes } from '@/mexerica/item-jobs/routes'
import { parseRequireQuote } from '@/mexerica/item-jobs/quote-target'
import { assertAgentModel, limitsModels } from '@/mexerica/ios-model-limits/guard'
import { parseItemJobs } from '@/mexerica/item-jobs/target'
import { readReserve } from '@/mexerica/reserve-policy'
import { parseNotifyMode } from '@/mexerica/news-only/mode'
import { parseRunRequestId } from '@/mexerica/trigger-run-now'
import { parseStopPoints } from '@/mexerica/stop-points/points'
import { parseTriggerTimeout } from '@/mexerica/trigger-timeout'
import { readAgendaRevision } from '@/routes/agent-triggers/agenda'
import {
  jsonObjectBody,
  triggerActor,
  webhookUrlFor,
  withClient,
} from '@/routes/agent-triggers/shared'

import type { TriggerType, WebhookAuthMode } from '@/lib/agent/trigger-db'
import type { AuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

export function registerTriggerItemRoutes(agentTriggersRoutes: Hono<{ Variables: AuthVariables }>) {
  // Get trigger. Team membership controls visibility; the desktop additionally
  // keeps secret reveal/copy controls restricted to trigger managers.
  agentTriggersRoutes.get('/:triggerId', async (c) => {
    const { triggerId } = c.req.param()

    return c.json(await getTrigger(triggerId, await triggerActor(c, c.req.query('teamId'))))
  })

  // What this trigger's fires spent over the last seven days. Reading it needs
  // no more than reading the trigger itself; a runtime that reported nothing
  // leaves the totals at zero rather than an estimate.
  agentTriggersRoutes.get('/:triggerId/usage', async (c) => {
    const { triggerId } = c.req.param()
    const actor = await triggerActor(c, c.req.query('teamId'))

    await getTrigger(triggerId, actor)

    return c.json(await getTriggerUsage(triggerId, actor.teamId))
  })

  agentTriggersRoutes.post('/:triggerId/copy', async (c) => {
    const actor = withClient(c, await triggerActor(c, c.req.query('teamId')))

    assertHumanCopy(actor)
    const body = await jsonObjectBody(c)
    const { name, messageTemplate, targetSessionId, configRevision, dedupeKey } = body

    if (
      typeof name !== 'string' ||
      typeof messageTemplate !== 'string' ||
      typeof targetSessionId !== 'string' ||
      typeof configRevision !== 'number' ||
      !Number.isSafeInteger(configRevision) ||
      configRevision < 0 ||
      typeof dedupeKey !== 'string' ||
      !/^calendar:[\da-f-]{36}$/i.test(dedupeKey)
    )
      throw new AppError(400, 'invalid_request', 'Choose a destination and review the copy first')

    const created = await copyAutomation(
      c.req.param('triggerId'),
      { name, messageTemplate, targetSessionId, configRevision, dedupeKey },
      actor,
    )

    return c.json(created, 201)
  })

  // Create trigger
  agentTriggersRoutes.post('/', async (c) => {
    const body = await jsonObjectBody(c)

    if (typeof body.name !== 'string')
      throw new AppError(400, 'invalid_request', 'name is required')
    if (typeof body.messageTemplate !== 'string') {
      throw new AppError(400, 'invalid_request', 'messageTemplate is required')
    }

    if (typeof body.targetSessionId !== 'string') {
      throw new AppError(400, 'invalid_request', 'targetSessionId is required')
    }

    const actor = withClient(c, await triggerActor(c, body.teamId))
    const timeoutSeconds = parseTriggerTimeout(body.timeoutSeconds)
    const stopPoints = parseStopPoints(body.stopPoints)
    const itemJobs = parseItemJobs(body.itemJobs)
    const requireQuote = parseRequireQuote(body.requireQuote)
    const notifyMode = parseNotifyMode(body.notifyMode)
    const created = await createTrigger(
      {
        targetSessionId: body.targetSessionId,
        name: body.name,
        triggerType: body.triggerType as TriggerType,
        ...(typeof body.cronExpression === 'string' ? { cronExpression: body.cronExpression } : {}),
        ...(typeof body.timeZone === 'string' ? { timeZone: body.timeZone } : {}),
        ...(body.precheck !== undefined ? { precheck: body.precheck } : {}),
        ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
        messageTemplate: body.messageTemplate,
        ...(typeof body.expiresAt === 'string' ? { expiresAt: new Date(body.expiresAt) } : {}),
        ...(timeoutSeconds !== undefined ? { timeoutSeconds } : {}),
        ...(stopPoints ? { stopPoints } : {}),
        ...(itemJobs === undefined ? {} : { itemJobs }),
        ...(requireQuote === undefined ? {} : { requireQuote }),
        ...(notifyMode ? { notifyMode } : {}),
        ...(typeof body.dedupeKey === 'string' ? { dedupeKey: body.dedupeKey } : {}),
        ...(typeof body.minIntervalSeconds === 'number'
          ? { minIntervalSeconds: body.minIntervalSeconds }
          : {}),
        ...(body.payloadFilters !== undefined ? { payloadFilters: body.payloadFilters } : {}),
        ...(body.webhookAuthMode !== undefined
          ? { webhookAuthMode: body.webhookAuthMode as WebhookAuthMode }
          : {}),
        ...(body.webhookSigningSecret !== undefined
          ? { webhookSigningSecret: body.webhookSigningSecret as string }
          : {}),
        ...(body.composio !== undefined ? { composio: body.composio } : {}),
        ...(body.place !== undefined ? { place: body.place } : {}),
        ...(body.scheduledGate !== undefined ? { scheduledGate: body.scheduledGate } : {}),
      },
      {
        ...actor,
        source: 'user',
        ...(actor.sessionId ? { sourceContext: { sessionId: actor.sessionId } } : {}),
      },
    )

    return c.json(
      {
        ...created,
        ...(created.triggerType === 'webhook'
          ? { webhookUrl: webhookUrlFor(created.id), secretHeader: 'X-Webhook-Secret' }
          : {}),
        ...(created.triggerType === 'cron' && created.cronExpression
          ? {
              nextRuns: nextCronRuns(created.cronExpression, 3, created.timeZone),
              timeZone: created.timeZone ?? CRON_TIME_ZONE,
            }
          : {}),
      },
      201,
    )
  })

  // Update trigger (name, enabled, messageTemplate, cronExpression, expiresAt)
  agentTriggersRoutes.patch('/:triggerId', async (c) => {
    const { triggerId } = c.req.param()
    const body = await jsonObjectBody(c)
    const actor = withClient(c, await triggerActor(c, body.teamId ?? c.req.query('teamId')))

    // A Trigger belongs to the one Task it was created in.
    if (body.targetSessionId !== undefined) {
      throw new AppError(
        400,
        'invalid_target_session',
        'A Trigger stays in the job it was created in; create a new one in the other job',
      )
    }
    const { expiresAt } = body
    const timeoutSeconds = parseTriggerTimeout(body.timeoutSeconds, true)
    const stopPoints = parseStopPoints(body.stopPoints)
    const itemJobs = parseItemJobs(body.itemJobs)
    const requireQuote = parseRequireQuote(body.requireQuote)
    const notifyMode = parseNotifyMode(body.notifyMode)

    if (expiresAt !== undefined && expiresAt !== null && typeof expiresAt !== 'string') {
      throw new AppError(400, 'invalid_request', 'expiresAt must be an ISO timestamp or null')
    }
    const updated = await updateTrigger(triggerId, actor, {
      ...(body.reserve !== undefined ? { reserve: readReserve(body.reserve, actor) } : {}),
      ...readAgendaRevision(body),
      ...(typeof body.name === 'string' ? { name: body.name } : {}),
      ...(typeof body.messageTemplate === 'string'
        ? { messageTemplate: body.messageTemplate }
        : {}),
      ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
      ...(typeof body.cronExpression === 'string' ? { cronExpression: body.cronExpression } : {}),
      ...(typeof body.timeZone === 'string' ? { timeZone: body.timeZone } : {}),
      ...(body.precheck !== undefined ? { precheck: body.precheck } : {}),
      ...(typeof body.minIntervalSeconds === 'number'
        ? { minIntervalSeconds: body.minIntervalSeconds }
        : {}),
      // null removes the expiry.
      ...(expiresAt === null ? { expiresAt } : {}),
      ...(typeof expiresAt === 'string' ? { expiresAt: new Date(expiresAt) } : {}),
      ...(timeoutSeconds !== undefined ? { timeoutSeconds } : {}),
      ...(stopPoints ? { stopPoints } : {}),
      ...(itemJobs === undefined ? {} : { itemJobs }),
      ...(requireQuote === undefined ? {} : { requireQuote }),
      ...(notifyMode ? { notifyMode } : {}),
      ...(body.payloadFilters !== undefined ? { payloadFilters: body.payloadFilters } : {}),
      ...(body.webhookAuthMode !== undefined
        ? { webhookAuthMode: body.webhookAuthMode as WebhookAuthMode }
        : {}),
      ...(body.webhookSigningSecret !== undefined
        ? { webhookSigningSecret: body.webhookSigningSecret as string | null }
        : {}),
      ...(body.composioConfig !== undefined ? { composioConfig: body.composioConfig } : {}),
      ...(body.place !== undefined ? { place: body.place } : {}),
      ...(body.scheduledGate !== undefined ? { scheduledGate: body.scheduledGate } : {}),
    })

    return c.json(updated)
  })

  agentTriggersRoutes.delete('/:triggerId', async (c) => {
    const { triggerId } = c.req.param()

    await deleteTrigger(triggerId, withClient(c, await triggerActor(c, c.req.query('teamId'))))

    return c.json({ ok: true, deleted: true })
  })

  registerTriggerItemJobRoutes(agentTriggersRoutes, { triggerActor, jsonObjectBody })

  // A new webhook secret, shown once here; the old one is refused from the next delivery on.
  agentTriggersRoutes.post('/:triggerId/rotate-secret', async (c) => {
    const { triggerId } = c.req.param()
    const actor = withClient(c, await triggerActor(c, c.req.query('teamId')))
    const webhookSecret = await rotateTriggerSecret(triggerId, actor)

    return c.json({
      webhookUrl: webhookUrlFor(triggerId),
      webhookSecret,
      secretHeader: 'X-Webhook-Secret',
    })
  })

  // Queue one fire into the Trigger's bound Task, with an optional payload
  // override standing in for the webhook body.
  agentTriggersRoutes.post('/:triggerId/test-fire', async (c) => {
    const { triggerId } = c.req.param()
    const actor = await triggerActor(c, c.req.query('teamId'))

    // Accept an empty body (no payload override), but reject a non-empty
    // body that isn't valid JSON so client bugs surface instead of silently
    // falling through to the default test_fire payload.
    const rawBody = await c.req.text()
    let body: Record<string, unknown> = {}

    if (rawBody.trim()) {
      let parsed: unknown

      try {
        parsed = JSON.parse(rawBody)
      } catch {
        throw new AppError(400, 'invalid_request', 'Body must be valid JSON')
      }
      // JSON.parse('null') / '"x"' / '[]' all return non-object values; reading
      // .payload on them would either be undefined or throw, so reject upfront.
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new AppError(400, 'invalid_request', 'Body must be a JSON object')
      }
      body = parsed as Record<string, unknown>
    }

    if (limitsModels(c)) {
      const { targetSessionId } = await getTrigger(triggerId, actor)

      if (targetSessionId) await assertAgentModel(c, targetSessionId, c.get('userId'))
    }
    const result = await testFireTrigger(
      triggerId,
      actor,
      body.payload && typeof body.payload === 'object' ? body.payload : undefined,
      parseRunRequestId(body.requestId),
    )

    return c.json({
      ok: true,
      fired: result.name,
      ...(result.duplicate ? { duplicate: true } : {}),
    })
  })
}
