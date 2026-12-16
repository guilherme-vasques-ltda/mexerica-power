// Deterministic server-side provenance resolution for external connector writes (MEP-900).
// Provenance is derived strictly from verified token claims and trusted server/DB state,
// never from text supplied by the model or tool arguments.
import { normalizeConversationTriggerRun } from '@/lib/agent/conversation-trigger-run'
import { getConversationBySessionId } from '@/lib/agent/db'
import { getNuphosUserById } from '@/lib/identity'

import {
  appendProvenanceStamp,
  escapeProvenanceHtml,
  formatProvenanceStamp,
  sanitizeProvenanceLabel,
} from './connector-provenance-format'
import {
  applyProvenanceToExternalPayload,
  isProvenanceStampedComposioTool,
  stampComposioToolArguments,
} from './connector-provenance-payloads'

import type { AutomationProvenanceOrigin, ResolvedProvenance } from './connector-provenance-format'
import type { ExternalPayloadTarget } from './connector-provenance-payloads'
import type { AgentConversation } from '@/lib/agent/db'
import type { PreviewMcpClaims } from '@/lib/claude-code-preview/mcp-token'

export {
  appendProvenanceStamp,
  applyProvenanceToExternalPayload,
  escapeProvenanceHtml,
  formatProvenanceStamp,
  isProvenanceStampedComposioTool,
  sanitizeProvenanceLabel,
  stampComposioToolArguments,
}
export type { AutomationProvenanceOrigin, ExternalPayloadTarget, ResolvedProvenance }

export type ProvenanceConversationSnapshot = Pick<
  Partial<AgentConversation>,
  | 'sessionId'
  | 'userId'
  | 'title'
  | 'kind'
  | 'external'
  | 'delegation'
  | 'webhookId'
  | 'claudeCodePreviewContext'
> & { metadata?: { source?: string; trigger?: unknown } | null }

export type ResolveProvenanceInput = {
  ownerUserId: string
  actorUserId?: string | null
  actorDisplayName?: string | null
  humanTurn?: boolean
  actorChainSub?: string | null
  conversation?: ProvenanceConversationSnapshot | null
  botTitle?: string | null
  explicitOrigin?: AutomationProvenanceOrigin | null
}

export type ProvenanceClaims = Pick<PreviewMcpClaims, 'sub' | 'own' | 'sid' | 'tid' | 'act'> & {
  hum?: boolean
  botId?: string
}

const EXTERNAL_CHANNEL_PREFIXES = ['slack', 'discord', 'whatsapp', 'telegram', 'lark'] as const

function originFromSource(source: string | undefined): AutomationProvenanceOrigin | null {
  if (!source) return null
  const normalized = source.trim().toLowerCase()

  if (
    ['webhook', 'agent.webhook', 'resource.webhook'].includes(normalized) ||
    normalized.startsWith('webhook.')
  )
    return 'webhook'
  if (
    ['reminder_task', 'reminder', 'agent.reminder'].includes(normalized) ||
    normalized.startsWith('reminder.')
  )
    return 'reminder_task'
  if (
    ['trigger', 'agent.trigger', 'agent.resource'].includes(normalized) ||
    normalized.startsWith('trigger.')
  )
    return 'trigger'
  if (['delegation', 'create_thread', 'agent.thread'].includes(normalized)) return 'delegation'
  if (
    normalized === 'external_channel' ||
    EXTERNAL_CHANNEL_PREFIXES.some((p) => normalized === p || normalized.startsWith(`${p}.`))
  )
    return 'external_channel'

  return null
}

function isWebhookContext(
  conv: ProvenanceConversationSnapshot | null | undefined,
  triggerRun: ReturnType<typeof normalizeConversationTriggerRun>,
  sourceOrigin: AutomationProvenanceOrigin | null,
): boolean {
  return triggerRun?.kind === 'webhook' || Boolean(conv?.webhookId) || sourceOrigin === 'webhook'
}

function isReminderContext(
  conv: ProvenanceConversationSnapshot | null | undefined,
  sourceOrigin: AutomationProvenanceOrigin | null,
): boolean {
  return (
    sourceOrigin === 'reminder_task' ||
    Boolean(conv?.claudeCodePreviewContext?.activeTurnKey?.startsWith('reminder-task-'))
  )
}

function isTriggerContext(
  conv: ProvenanceConversationSnapshot | null | undefined,
  triggerRun: ReturnType<typeof normalizeConversationTriggerRun>,
  sourceOrigin: AutomationProvenanceOrigin | null,
): boolean {
  const preview = conv?.claudeCodePreviewContext

  return (
    preview?.activeTurnOrigin === 'trigger' ||
    Boolean(preview?.activeScheduledTriggerId) ||
    Boolean(preview?.pluginWake) ||
    Boolean(triggerRun) ||
    sourceOrigin === 'trigger'
  )
}

function isDelegationContext(
  input: ResolveProvenanceInput,
  sourceOrigin: AutomationProvenanceOrigin | null,
): boolean {
  return (
    Boolean(input.conversation?.delegation) ||
    Boolean(input.actorChainSub) ||
    sourceOrigin === 'delegation'
  )
}

function isExternalChannelContext(
  conv: ProvenanceConversationSnapshot | null | undefined,
  sourceOrigin: AutomationProvenanceOrigin | null,
): boolean {
  return (
    Boolean(conv?.external) ||
    conv?.kind === 'channel' ||
    Boolean(conv?.claudeCodePreviewContext?.notebookSource?.channelId) ||
    sourceOrigin === 'external_channel'
  )
}

function detectAutomationOrigin(input: ResolveProvenanceInput): AutomationProvenanceOrigin | null {
  if (input.explicitOrigin) return input.explicitOrigin
  const conv = input.conversation
  const triggerRun = normalizeConversationTriggerRun(conv?.metadata)
  const sourceOrigin = originFromSource(conv?.metadata?.source)

  if (isWebhookContext(conv, triggerRun, sourceOrigin)) return 'webhook'
  if (isReminderContext(conv, sourceOrigin)) return 'reminder_task'
  if (isTriggerContext(conv, triggerRun, sourceOrigin)) return 'trigger'
  if (isDelegationContext(input, sourceOrigin)) return 'delegation'
  if (isExternalChannelContext(conv, sourceOrigin)) return 'external_channel'

  return null
}

export function resolveConnectorProvenance(input: ResolveProvenanceInput): ResolvedProvenance {
  const origin = detectAutomationOrigin(input)
  const botTitle = sanitizeProvenanceLabel(
    input.botTitle ?? input.conversation?.title,
    'Mexerica',
    {
      replaceDoubleQuotes: true,
    },
  )
  const actorUserId = typeof input.actorUserId === 'string' ? input.actorUserId.trim() : ''

  if (actorUserId && actorUserId !== input.ownerUserId) {
    const displayName = sanitizeProvenanceLabel(
      input.actorDisplayName ?? actorUserId,
      'another user',
    )

    return {
      kind: 'third_party',
      actorUserId,
      displayName,
      botTitle,
      ...(origin ? { origin } : {}),
    }
  }
  if (origin) return { kind: 'automation', origin, botTitle }
  if (input.humanTurn === false) return { kind: 'automation', origin: 'trigger', botTitle }

  return { kind: 'owner_direct' }
}

function firstNonEmpty(...values: (string | null | undefined)[]): string | undefined {
  return values.find((value) => typeof value === 'string' && value.trim().length > 0) ?? undefined
}

export async function resolveProvenanceForClaims(
  claims: ProvenanceClaims,
): Promise<ResolvedProvenance> {
  const conversation = await getConversationBySessionId(claims.sid).catch(() => null)
  const botConversation =
    claims.botId && claims.botId !== claims.sid
      ? await getConversationBySessionId(claims.botId).catch(() => null)
      : null
  const actor =
    claims.sub !== claims.own ? await getNuphosUserById(claims.sub).catch(() => null) : null
  const actorDisplayName = firstNonEmpty(actor?.name, actor?.username, actor?.email, claims.sub)

  return resolveConnectorProvenance({
    ownerUserId: claims.own,
    actorUserId: claims.sub,
    actorDisplayName,
    humanTurn: claims.hum === true,
    actorChainSub: claims.act?.sub ?? null,
    conversation,
    botTitle: botConversation?.title ?? conversation?.title,
  })
}
