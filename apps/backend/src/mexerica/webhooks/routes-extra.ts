import { z } from 'zod'

import { encryptWebhookSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { withoutHiddenSessions } from '@/lib/identity/token-team-scope'
import { getTeamMembership } from '@/lib/identity'
import { parseObjectId } from '@/lib/objectid'
import { teamWebhooks, webhookDeliveries } from '@/lib/webhooks/store'
import { nextRevision, savedState } from '@/mexerica/webhook-secrets'

import { effectiveWebhookPrincipal } from './authorization'
import {
  DEFAULT_ROTATION_GRACE_HOURS,
  MAX_ROTATION_GRACE_HOURS,
  generateWebhookSigningSecret,
  requireWebhookSealingKey,
} from './signing'

import type { TeamWebhook, WebhookDelivery } from '@/lib/webhooks/store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Hono } from 'hono'

const rotateSchema = z.object({
  graceHours: z
    .number()
    .finite()
    .min(0)
    .max(MAX_ROTATION_GRACE_HOURS)
    .default(DEFAULT_ROTATION_GRACE_HOURS),
})

const limitSchema = z.coerce.number().int().min(1).max(100).default(50)

/** Returns non-secret signing metadata for API responses. */
export function webhookSigningMetadata(
  hook: Pick<TeamWebhook, 'signingSecret' | 'signingSecretRotatedAt'>,
) {
  return {
    hasSigningSecret: Boolean(hook.signingSecret),
    signingSecretRotatedAt: hook.signingSecretRotatedAt ?? null,
  }
}

function summarizeDelivery(delivery: WebhookDelivery) {
  return {
    id: delivery._id,
    event: delivery.type ?? delivery.hint ?? null,
    sessionId: delivery.sessionId,
    state: delivery.state,
    attempts: delivery.attempts,
    status: delivery.lastStatus ?? null,
    error: delivery.lastError ?? null,
    createdAt: delivery.createdAt,
    nextAttemptAt: delivery.nextAttemptAt,
    deliveredAt: delivery.deliveredAt ?? null,
  }
}

function parseRotateBody(raw: string): { graceHours: number } {
  let json: unknown = {}

  if (raw.trim()) {
    try {
      json = JSON.parse(raw)
    } catch {
      throw new AppError(400, 'invalid_json', 'Request body must be valid JSON.')
    }
  }
  const parsed = rotateSchema.safeParse(json)

  if (!parsed.success) {
    throw new AppError(400, 'validation_error', 'Invalid rotation options.', parsed.error.flatten())
  }

  return parsed.data
}

async function findTeamHook(teamId: string, id: string): Promise<TeamWebhook> {
  const hook = await teamWebhooks().findOne({ _id: parseObjectId(id, 'webhookId'), teamId })

  if (!hook) throw new AppError(404, 'webhook_not_found', 'Webhook not found.')

  return hook
}

/** Registers secret rotation, delivery history, and manual retry endpoints on `routes`. */
export function registerMexericaWebhookRoutes(
  routes: Hono<{ Variables: TeamAuthVariables }>,
  view: (hook: TeamWebhook, authorizationValid?: boolean) => Record<string, unknown>,
): void {
  routes.post('/:id/rotate-secret', async (c) => {
    requireWebhookSealingKey()
    const { graceHours } = parseRotateBody(await c.req.text())
    const hook = await findTeamHook(c.get('teamId'), c.req.param('id'))
    const secret = generateWebhookSigningSecret()
    const encrypted = encryptWebhookSecret(secret)
    const now = new Date()
    const previous =
      graceHours > 0 && hook.signingSecret
        ? {
            value: hook.signingSecret,
            expiresAt: new Date(now.getTime() + graceHours * 60 * 60 * 1000),
          }
        : undefined
    const updated = await teamWebhooks().findOneAndUpdate(
      savedState(hook),
      {
        $set: {
          signingSecret: encrypted,
          signingSecretRotatedAt: now,
          ...(previous ? { previousSigningSecret: previous } : {}),
          updatedAt: nextRevision(hook.updatedAt),
        },
        ...(previous ? {} : { $unset: { previousSigningSecret: '' as const } }),
      },
      { returnDocument: 'after' },
    )

    if (!updated) {
      throw new AppError(
        409,
        'webhook_changed',
        'The webhook changed meanwhile. Reload and try again.',
      )
    }
    const membership = await getTeamMembership(effectiveWebhookPrincipal(updated), updated.teamId)

    return c.json({
      webhook: view(updated, membership?.role === 'ADMINISTRATOR'),
      signingSecret: secret,
    })
  })

  routes.get('/:id/deliveries', async (c) => {
    const teamId = c.get('teamId')
    const hook = await findTeamHook(teamId, c.req.param('id'))
    const limitResult = limitSchema.safeParse(c.req.query('limit'))

    if (!limitResult.success) {
      throw new AppError(400, 'validation_error', 'Invalid limit parameter.')
    }
    const rows = await webhookDeliveries()
      .find(
        { webhookId: hook._id, teamId, ...withoutHiddenSessions() },
        { projection: { body: 0 } },
      )
      .sort({ createdAt: -1 })
      .limit(limitResult.data)
      .toArray()

    return c.json({ deliveries: rows.map(summarizeDelivery) })
  })

  routes.post('/:id/deliveries/:deliveryId/retry', async (c) => {
    const teamId = c.get('teamId')
    const hook = await findTeamHook(teamId, c.req.param('id'))
    const deliveryId = c.req.param('deliveryId')
    const now = new Date()
    const updated = await webhookDeliveries().findOneAndUpdate(
      {
        _id: deliveryId,
        webhookId: hook._id,
        teamId,
        state: 'failed',
        ...withoutHiddenSessions(),
      },
      {
        $set: { state: 'pending', attempts: 0, nextAttemptAt: now, retryWindowStartAt: now },
        $unset: { lastError: '' as const, deliveredAt: '' as const, lastStatus: '' as const },
      },
      { returnDocument: 'after' },
    )

    if (!updated) {
      const existing = await webhookDeliveries().findOne({
        _id: deliveryId,
        webhookId: hook._id,
        teamId,
        ...withoutHiddenSessions(),
      })

      if (!existing) throw new AppError(404, 'delivery_not_found', 'Delivery not found.')
      throw new AppError(409, 'delivery_not_failed', 'Only failed deliveries can be retried.')
    }

    return c.json({ delivery: summarizeDelivery(updated) })
  })
}
