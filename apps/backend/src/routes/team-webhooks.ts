// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { encryptWebhookSecret } from '@/lib/byos/secrets'
import { AppError } from '@/lib/errors'
import { getTeamMembers, getTeamMembership } from '@/lib/identity'
import { blockedUrlReason } from '@/lib/net/safe-outbound'
import { parseObjectId } from '@/lib/objectid'
import { zv } from '@/lib/validate'
import { sendWebhook } from '@/lib/webhooks/deliver'
import { WEBHOOK_EVENTS, newEventId, teamWebhooks, webhookDeliveries } from '@/lib/webhooks/store'
import { nextRevision, savedState, urlChanged } from '@/mexerica/webhook-secrets'
import {
  effectiveWebhookPrincipal,
  summarizeWebhookAuthorization,
} from '@/mexerica/webhooks/authorization'
import {
  registerMexericaWebhookRoutes,
  webhookSigningMetadata,
} from '@/mexerica/webhooks/routes-extra'
import { sealNewWebhookSigningSecret } from '@/mexerica/webhooks/signing'
import { DEFAULT_WEBHOOK_SCOPE, WEBHOOK_SCOPES } from '@/mexerica/webhooks/subscriptions'
import { requireTeamRole } from '@/middleware/auth'

import type { TeamWebhook } from '@/lib/webhooks/store'
import type { TeamAuthVariables } from '@/middleware/auth'

export const teamWebhooksRoutes = new Hono<{ Variables: TeamAuthVariables }>()

const MAX_WEBHOOKS = 20
// Set by Nuphos on every request, or by the HTTP client.
const RESERVED_HEADER =
  /^(host|content-length|content-type|transfer-encoding|connection|user-agent|accept-encoding|webhook-.*|x-mexerica-.*)$/i

const url = z
  .string()
  .max(2048)
  .superRefine((u, ctx) => {
    const reason = u.startsWith('https://') ? blockedUrlReason(u) : 'URL must be https://'

    if (reason) ctx.addIssue({ code: z.ZodIssueCode.custom, message: reason })
  })
const headerName = z
  .string()
  .regex(/^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/, 'Invalid header name')
  .refine((name) => !RESERVED_HEADER.test(name), 'This header is set by Mexerica')
const headerValue = z
  .string()
  .min(1)
  .max(4096)
  .regex(/^[^\r\n\0]*$/, 'Invalid header value')
const uniqueNames = (headers: { name: string }[]) =>
  new Set(headers.map((h) => h.name.toLowerCase())).size === headers.length
const events = z
  .array(z.enum(WEBHOOK_EVENTS))
  .min(1)
  .transform((list) => [...new Set(list)])

const scope = z.enum(WEBHOOK_SCOPES)

const createSchema = z.object({
  name: z.string().trim().min(1).max(64),
  url,
  scope: scope.default(DEFAULT_WEBHOOK_SCOPE),
  events,
  headers: z
    .array(z.object({ name: headerName, value: headerValue }))
    .max(10)
    .refine(uniqueNames, 'Duplicate header')
    .default([]),
  enabled: z.boolean().default(true),
})

const updateSchema = z.object({
  name: z.string().trim().min(1).max(64).optional(),
  url: url.optional(),
  scope: scope.optional(),
  events: events.optional(),
  /** The full list; a header without a value keeps its stored one. */
  headers: z
    .array(z.object({ name: headerName, value: headerValue.optional() }))
    .max(10)
    .refine(uniqueNames, 'Duplicate header')
    .optional(),
  enabled: z.boolean().optional(),
  reauthorize: z.boolean().optional(),
})

function view(hook: TeamWebhook, authorizationValid?: boolean) {
  return {
    id: hook._id.toHexString(),
    name: hook.name,
    url: hook.url,
    scope: hook.scope ?? DEFAULT_WEBHOOK_SCOPE,
    events: hook.events,
    headers: hook.headers.map((h) => h.name),
    enabled: hook.enabled,
    disabledReason: hook.disabledReason ?? null,
    lastDelivery: hook.lastDelivery ?? null,
    ...webhookSigningMetadata(hook),
    ...(authorizationValid === undefined ? {} : { authorizationValid }),
    createdAt: hook.createdAt,
    updatedAt: hook.updatedAt,
  }
}

async function findHook(teamId: string, id: string): Promise<TeamWebhook> {
  const hook = await teamWebhooks().findOne({ _id: parseObjectId(id, 'webhookId'), teamId })

  if (!hook) throw new AppError(404, 'webhook_not_found', 'Webhook not found.')

  return hook
}

// URLs and header names describe the team's systems: administrators only.
teamWebhooksRoutes.use('*', requireTeamRole('ADMINISTRATOR'))

teamWebhooksRoutes.get('/', async (c) => {
  const teamId = c.get('teamId')
  const [hooks, members] = await Promise.all([
    teamWebhooks().find({ teamId }).sort({ createdAt: 1 }).toArray(),
    getTeamMembers(teamId),
  ])

  return c.json({
    webhooks: hooks.map((hook) => view(hook, summarizeWebhookAuthorization(hook, members))),
    events: WEBHOOK_EVENTS,
  })
})

teamWebhooksRoutes.post('/', zv('json', createSchema), async (c) => {
  const input = c.req.valid('json')
  const teamId = c.get('teamId')

  if ((await teamWebhooks().countDocuments({ teamId })) >= MAX_WEBHOOKS)
    throw new AppError(
      409,
      'webhook_limit',
      `A team can have up to ${String(MAX_WEBHOOKS)} webhooks.`,
    )
  const now = new Date()
  const sealedSecret = sealNewWebhookSigningSecret()
  const hook: TeamWebhook = {
    _id: new ObjectId(),
    teamId,
    ...input,
    headers: input.headers.map((h) => ({ name: h.name, value: encryptWebhookSecret(h.value) })),
    ...(sealedSecret ? { signingSecret: sealedSecret.encrypted, signingSecretRotatedAt: now } : {}),
    authorizedBy: c.get('userId'),
    createdBy: c.get('userId'),
    createdAt: now,
    updatedAt: now,
  }

  await teamWebhooks().insertOne(hook)

  return c.json(
    {
      webhook: view(hook, true),
      ...(sealedSecret ? { signingSecret: sealedSecret.secret } : {}),
    },
    201,
  )
})

function resolveNextHeaders(
  hook: TeamWebhook,
  moved: boolean,
  headers: { name: string; value?: string }[] | undefined,
) {
  const stored = new Map(moved ? [] : hook.headers.map((h) => [h.name.toLowerCase(), h.value]))

  return (moved ? (headers ?? []) : headers)?.map((h) => {
    const value =
      h.value === undefined ? stored.get(h.name.toLowerCase()) : encryptWebhookSecret(h.value)

    if (!value) throw new AppError(400, 'header_value_required', `Enter a value for ${h.name}.`)

    return { name: h.name, value }
  })
}

teamWebhooksRoutes.patch('/:id', zv('json', updateSchema), async (c) => {
  const { headers, reauthorize, ...rest } = c.req.valid('json')
  const hook = await findHook(c.get('teamId'), c.req.param('id'))
  const moved = urlChanged(hook.url, rest.url)
  const scopeChanged =
    rest.scope !== undefined && rest.scope !== (hook.scope ?? DEFAULT_WEBHOOK_SCOPE)
  const updatePrincipal = Boolean(reauthorize) || moved || scopeChanged
  const nextHeaders = resolveNextHeaders(hook, moved, headers)
  const rotatedForMove = moved ? sealNewWebhookSigningSecret() : null
  const now = new Date()
  const unsetFields: Record<string, ''> = {
    ...(rest.enabled ? { disabledReason: '' } : {}),
    ...(moved
      ? {
          previousSigningSecret: '',
          ...(rotatedForMove ? {} : { signingSecret: '', signingSecretRotatedAt: '' }),
        }
      : {}),
  }
  const updated = await teamWebhooks().findOneAndUpdate(
    savedState(hook),
    {
      $set: {
        ...rest,
        ...(nextHeaders ? { headers: nextHeaders } : {}),
        ...(updatePrincipal ? { authorizedBy: c.get('userId') } : {}),
        ...(rotatedForMove
          ? { signingSecret: rotatedForMove.encrypted, signingSecretRotatedAt: now }
          : {}),
        updatedAt: nextRevision(hook.updatedAt),
      },
      ...(Object.keys(unsetFields).length > 0 ? { $unset: unsetFields } : {}),
    },
    { returnDocument: 'after' },
  )

  if (!updated)
    throw new AppError(
      409,
      'webhook_changed',
      'The webhook changed meanwhile. Reload and try again.',
    )
  const authValid =
    updatePrincipal ||
    (await getTeamMembership(effectiveWebhookPrincipal(updated), updated.teamId))?.role ===
      'ADMINISTRATOR'

  return c.json({
    webhook: view(updated, authValid),
    ...(rotatedForMove ? { signingSecret: rotatedForMove.secret } : {}),
  })
})

teamWebhooksRoutes.delete('/:id', async (c) => {
  const hook = await findHook(c.get('teamId'), c.req.param('id'))

  await teamWebhooks().deleteOne({ _id: hook._id })
  await webhookDeliveries().deleteMany({ webhookId: hook._id })

  return c.json({ ok: true })
})

teamWebhooksRoutes.post('/:id/test', async (c) => {
  const hook = await findHook(c.get('teamId'), c.req.param('id'))
  const id = newEventId()
  const body = JSON.stringify({
    id,
    type: 'webhook.test',
    created_at: new Date().toISOString(),
    team_id: hook.teamId,
    data: {},
  })
  const { ok, status, error } = await sendWebhook(hook, id, body, 'webhook.test')

  return c.json({ ok, status, error: error ?? null })
})

registerMexericaWebhookRoutes(teamWebhooksRoutes, view)
