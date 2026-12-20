import { ObjectId } from 'mongodb'

import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { agentConversations } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'

import type { GeneralAccess } from '@/lib/agent/db/access'
import type { TeamWebhook, WebhookEvent } from '@/lib/webhooks/store'

export const WEBHOOK_SCOPES = ['session', 'team'] as const
export type WebhookScope = (typeof WEBHOOK_SCOPES)[number]
export type WebhookDeliveryVia = 'session' | 'team'
export const DEFAULT_WEBHOOK_SCOPE: WebhookScope = 'session'
export const MAX_TEAM_WEBHOOKS_FANOUT = 20

type ConversationLink = {
  teamId?: string
  webhookId?: string
  parentSessionId?: string
  kind?: string
  avatar?: string
  external?: string
  generalAccess?: GeneralAccess
  participantIds?: string[]
}

function isTeamShareableConversation(conv: ConversationLink): boolean {
  if (isBot(conv)) return false

  // Being invited lets someone read a private chat; it does not make the chat shared with the team.
  return generalAccessOf(conv) !== 'none'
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
  const rows = await db()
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
    .limit(MAX_TEAM_WEBHOOKS_FANOUT)
    .toArray()

  return rows.map((row) => row._id)
}

export type ResolvedWebhookTarget = {
  webhookId: ObjectId
  via: WebhookDeliveryVia
}

/**
 * Resolves all enabled webhook endpoints for `sessionId`: its session-bound webhook
 * (including non-Bot ancestor inheritance) plus any opt-in team-scoped webhooks for
 * shared non-Bot sessions, deduplicated with `session` winning over `team`.
 */
export async function resolveWebhookTargets(
  sessionId: string,
  hint?: WebhookEvent,
): Promise<{ teamId: string; targets: ResolvedWebhookTarget[] } | null> {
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
        generalAccess: 1,
        participantIds: 1,
      },
    },
  )

  if (!conv?.teamId || conv.external) return null
  const { teamId } = conv
  const shareable = isTeamShareableConversation(conv)
  const [sessionHookId, teamHookIds] = await Promise.all([
    resolveSessionWebhookId(conv, sessionId, teamId),
    shareable ? resolveTeamScopedWebhookIds(teamId, hint) : Promise.resolve([]),
  ])
  const unique = new Map<string, ResolvedWebhookTarget>()

  if (sessionHookId) {
    unique.set(sessionHookId.toHexString(), { webhookId: sessionHookId, via: 'session' })
  }
  for (const webhookId of teamHookIds) {
    const key = webhookId.toHexString()

    if (!unique.has(key)) unique.set(key, { webhookId, via: 'team' })
  }
  if (unique.size === 0) return null

  return { teamId, targets: [...unique.values()] }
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
