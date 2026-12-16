import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { requireTeamMember } from '@/middleware/auth'
import { teamWebhooksRoutes } from '@/routes/team-webhooks'

import type { ToolResult } from '@/lib/mcp/protocol'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { McpCallContext } from '@/routes/mcp/types'

// Method, whether it names one webhook, and the path after it.
const ROUTES: Record<string, [string, boolean, string?]> = {
  list: ['GET', false],
  create: ['POST', false],
  update: ['PATCH', true],
  delete: ['DELETE', true],
  test: ['POST', true, '/test'],
  rotate_secret: ['POST', true, '/rotate-secret'],
  deliveries: ['GET', true, '/deliveries'],
  retry_delivery: ['POST', true, '/deliveries'],
}

type WebhookRequestSpec =
  { error: string } | { method: string; path: string; body: string | undefined }

function buildWebhookRequest(
  action: string,
  teamId: string,
  webhookId: unknown,
  deliveryId: unknown,
  graceHours: unknown,
  limit: unknown,
  fields: Record<string, unknown>,
): WebhookRequestSpec {
  const [method, byId, suffix = ''] = ROUTES[action] ?? []

  if (!method) {
    return {
      error:
        'action must be list, create, update, delete, test, rotate_secret, deliveries or retry_delivery.',
    }
  }
  if (byId && typeof webhookId !== 'string')
    return { error: `webhook_id is required to ${action}.` }
  if (action === 'retry_delivery' && typeof deliveryId !== 'string') {
    return { error: 'delivery_id is required to retry_delivery.' }
  }
  const retrySuffix =
    action === 'retry_delivery'
      ? `/deliveries/${encodeURIComponent(String(deliveryId))}/retry`
      : suffix
  const limitParam =
    action === 'deliveries' && (typeof limit === 'number' || typeof limit === 'string')
      ? `?limit=${encodeURIComponent(String(limit))}`
      : ''
  const one = byId ? `/${encodeURIComponent(String(webhookId))}${retrySuffix}${limitParam}` : ''
  let body: string | undefined

  if (action === 'create' || action === 'update') body = JSON.stringify(fields)
  else if (action === 'rotate_secret' && graceHours !== undefined) {
    body = JSON.stringify({ graceHours })
  }

  return {
    method,
    path: `/teams/${encodeURIComponent(teamId)}/webhooks${one}`,
    body,
  }
}

/** Calls the Team settings routes themselves, for their admin gate, validation and masking. */
export async function nuphosWebhooks(
  args: Record<string, unknown>,
  ctx: McpCallContext,
): Promise<ToolResult> {
  const {
    action,
    team_id: teamId,
    webhook_id: webhookId,
    delivery_id: deliveryId,
    grace_hours: graceHours,
    limit,
    ...fields
  } = args

  if (typeof teamId !== 'string') return toolError('team_id is required.')
  const spec = buildWebhookRequest(
    String(action),
    teamId,
    webhookId,
    deliveryId,
    graceHours,
    limit,
    fields,
  )

  if ('error' in spec) return toolError(spec.error)
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('userId', ctx.userId)
    await next()
  })
  app.use('/teams/:teamId/*', requireTeamMember())
  app.route('/teams/:teamId/webhooks', teamWebhooksRoutes)
  const response = await app.request(spec.path, {
    method: spec.method,
    headers: { 'Content-Type': 'application/json' },
    body: spec.body,
  })
  const body = (await response.json().catch(() => ({}))) as {
    error?: { message?: string; details?: unknown }
  }

  if (response.ok) return toolResult(body)
  const message = body.error?.message ?? `HTTP ${String(response.status)}`
  const details = body.error?.details ? ` ${JSON.stringify(body.error.details)}` : ''

  return toolError(message + details)
}
