import { ObjectId } from 'mongodb'

import { isBot } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'

import type { TeamWebhook, WebhookEvent } from '@/lib/webhooks/store'

export const WEBHOOK_SCOPES = ['session', 'team'] as const
export type WebhookScope = (typeof WEBHOOK_SCOPES)[number]
export const DEFAULT_WEBHOOK_SCOPE: WebhookScope = 'session'
export const MAX_TEAM_WEBHOOKS_FANOUT = 20

type ConversationLink = {
  teamId?: string
  webhookId?: string
  parentSessionId?: string
  kind?: string
  avatar?: string
  external?: string
}

async function resolveSessionWebhookId(
  first: ConversationLink,
  sessionId: string,
  teamId: string,
): Promise<ObjectId | null> {
  const seen = new Set([sessionId])
  let link: ConversationLink | null = first

  while (
    link &&
    !link.webhookId &&
    !isBot(link) &&
    link.parentSessionId &&
    !seen.has(link.parentSessionId)
  ) {
    seen.add(link.parentSessionId)
    link = await agentConversations().findOne(
      { sessionId: link.parentSessionId, teamId },
      { projection: { webhookId: 1, parentSessionId: 1, kind: 1, avatar: 1 } },
    )
  }
  if (!link?.webhookId || !ObjectId.isValid(link.webhookId)) return null
  const hook = await db()
    .collection<TeamWebhook>('team_webhooks')
    .findOne(
      { _id: new ObjectId(link.webhookId), teamId, enabled: true },
      { projection: { _id: 1 } },
    )

  return hook?._id ?? null
}

async function resolveTeamScopedWebhookIds(
  teamId: string,
  hint?: WebhookEvent,
): Promise<ObjectId[]> {
  const cursor = db()
    .collection<TeamWebhook>('team_webhooks')
    .find(
      {
        teamId,
        enabled: true,
        scope: 'team',
        ...(hint ? { events: hint } : {}),
      },
      { projection: { _id: 1 } },
    )
  const rows =
    typeof cursor.limit === 'function'
      ? await cursor.limit(MAX_TEAM_WEBHOOKS_FANOUT).toArray()
      : (await cursor.toArray()).slice(0, MAX_TEAM_WEBHOOKS_FANOUT)

  return rows.map((row) => row._id)
}

/**
 * Resolves all enabled webhook endpoints for `sessionId`: its session-bound webhook
 * (including non-Bot ancestor inheritance) plus any opt-in team-scoped webhooks, deduplicated.
 */
export async function resolveWebhookTargets(
  sessionId: string,
  hint?: WebhookEvent,
): Promise<{ teamId: string; webhookIds: ObjectId[] } | null> {
  const conv = await agentConversations().findOne(
    { sessionId },
    {
      projection: {
        teamId: 1,
        webhookId: 1,
        parentSessionId: 1,
        kind: 1,
        avatar: 1,
        external: 1,
      },
    },
  )

  if (!conv?.teamId || conv.external) return null
  const { teamId } = conv
  const [sessionHookId, teamHookIds] = await Promise.all([
    resolveSessionWebhookId(conv, sessionId, teamId),
    resolveTeamScopedWebhookIds(teamId, hint),
  ])
  const unique = new Map<string, ObjectId>()

  if (sessionHookId) unique.set(sessionHookId.toHexString(), sessionHookId)
  for (const id of teamHookIds) unique.set(id.toHexString(), id)
  if (unique.size === 0) return null

  return { teamId, webhookIds: [...unique.values()] }
}

/** Strips raw tool arguments from `tool_authorization` requests before sending webhook JSON. */
export function sanitizeWebhookNotificationParams(
  params: Record<string, unknown>,
): Record<string, unknown> {
  if (!Array.isArray(params.requests)) return params
  const requests = params.requests as unknown[]
  const sanitized = requests.map((entry): unknown => {
    if (!entry || typeof entry !== 'object') return entry
    const record = entry as Record<string, unknown>

    if (record.category !== 'tool_authorization') return entry
    const { input: _input, ...safe } = record

    return safe
  })

  return { ...params, requests: sanitized }
}
