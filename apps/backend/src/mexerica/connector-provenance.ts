// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Fail-closed server-side provenance resolution for external connector writes (MEP-900).
// Provenance is derived strictly from verified token claims and trusted server/DB state,
// never from model-editable titles or tool arguments.
import { normalizeConversationTriggerRun } from '@/lib/agent/conversation-trigger-run'
import { getConversationBySessionId } from '@/lib/agent/db'
import { getNuphosUserById } from '@/lib/identity'

import { sanitizeProvenanceLabel } from './connector-provenance-format'
import { DIRECT_APP_SOURCES, originFromSource } from './connector-provenance-turn'

import type {
  AutomationProvenanceOrigin,
  ResolvedProvenance,
  TokenProvenance,
} from './connector-provenance-format'
import type { ProvenanceConversationSnapshot } from './connector-provenance-turn'
import type { PreviewMcpClaims } from '@/lib/claude-code-preview/mcp-token'

export {
  provenanceHandoutMetadata,
  stampDirectGmailMimeMessage,
  stampGitHubWritePayload,
  stampLinearMutationVariables,
} from './connector-provenance-direct'
export type { ProvenanceHandoutMetadata } from './connector-provenance-direct'
export {
  appendProvenanceBlock,
  appendProvenanceStamp,
  escapeProvenanceHtml,
  escapeProvenanceMarkdown,
  formatProvenanceLine,
  formatProvenanceStamp,
  isTokenProvenance,
  sanitizeProvenanceLabel,
} from './connector-provenance-format'
export type {
  AutomationProvenanceOrigin,
  ProvenanceFormat,
  ResolvedProvenance,
  TokenProvenance,
} from './connector-provenance-format'
export {
  applyProvenanceToExternalPayload,
  enforceComposioToolProvenance,
  enforceComposioToolProvenanceWithFields,
  stampComposioToolArguments,
} from './connector-provenance-payloads'
export type { ExternalPayloadTarget } from './connector-provenance-payloads'
export {
  classifyComposioToolProvenance,
  isProvenanceStampedComposioTool,
} from './connector-provenance-tools'
export type { ComposioProvenanceAction } from './connector-provenance-tools'
export { resolveTurnOwnerRequestId, resolveTurnProvenanceToken } from './connector-provenance-turn'
export type {
  ProvenanceConversationSnapshot,
  TurnProvenanceArgs,
} from './connector-provenance-turn'

export type ResolveProvenanceInput = {
  ownerUserId: string
  actorUserId?: string | null
  actorDisplayName?: string | null
  actorVerifiedEmail?: string | null
  humanTurn?: boolean
  actorChainSub?: string | null
  expectedTeamId?: string | null
  tokenProvenance?: TokenProvenance | null
  /** Live `ownerRequestId` from JWT `req` claim; must match `conversation.claudeCodePreviewContext.ownerRequestId`. */
  ownerRequestId?: string | null
  conversation?: ProvenanceConversationSnapshot | null
  botSessionId?: string | null
  /** Only server-approved labels (never model-editable conversation.title). */
  trustedBotLabel?: string | null
  explicitOrigin?: AutomationProvenanceOrigin | null
}

export type ProvenanceClaims = Pick<
  PreviewMcpClaims,
  'sub' | 'own' | 'sid' | 'tid' | 'act' | 'prv' | 'req'
> & { hum?: boolean; botId?: string }

function shortStableId(value: string | null | undefined): string {
  if (typeof value !== 'string') return ''

  return value
    .trim()
    .replace(/[^A-Za-z0-9_-]/gu, '')
    .slice(0, 12)
}

function resolveBotLabel(
  botSessionId: string | null | undefined,
  trustedBotLabel: string | null | undefined,
): string {
  if (typeof trustedBotLabel === 'string' && trustedBotLabel.trim()) {
    return sanitizeProvenanceLabel(trustedBotLabel, 'Mexerica', { replaceDoubleQuotes: true })
  }
  const tag = shortStableId(botSessionId)

  return tag ? `bot:${tag}` : 'Mexerica'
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

function isWebhookConversation(
  conv: ProvenanceConversationSnapshot | null | undefined,
  triggerRun: ReturnType<typeof normalizeConversationTriggerRun>,
  sourceOrigin: AutomationProvenanceOrigin | null,
): boolean {
  return triggerRun?.kind === 'webhook' || Boolean(conv?.webhookId) || sourceOrigin === 'webhook'
}

function detectConversationOrigin(
  conv: ProvenanceConversationSnapshot | null | undefined,
  actorChainSub: string | null | undefined,
): AutomationProvenanceOrigin | null {
  const triggerRun = normalizeConversationTriggerRun(conv?.metadata)
  const sourceOrigin = originFromSource(conv?.metadata?.source)

  if (isWebhookConversation(conv, triggerRun, sourceOrigin)) return 'webhook'
  if (sourceOrigin === 'reminder_task') return 'reminder_task'
  if (isTriggerContext(conv, triggerRun, sourceOrigin)) return 'trigger'
  if (conv?.delegation || actorChainSub || sourceOrigin === 'delegation') return 'delegation'
  if (isExternalChannelContext(conv, sourceOrigin)) return 'external_channel'

  return null
}

function detectAutomationOrigin(input: ResolveProvenanceInput): AutomationProvenanceOrigin | null {
  if (input.explicitOrigin) return input.explicitOrigin
  if (input.tokenProvenance && input.tokenProvenance !== 'owner_direct') {
    return input.tokenProvenance
  }

  return detectConversationOrigin(input.conversation, input.actorChainSub)
}

function contextMatchesDirectTurn(
  ctx: ProvenanceConversationSnapshot['claudeCodePreviewContext'],
  reqId: string,
): boolean {
  if (!ctx?.activeTurnKey || !ctx.ownerRequestId) return false

  return (
    ctx.directTurnNonce === reqId && ctx.activeTurnOrigin === 'user' && ctx.activeTurnHuman === true
  )
}

function hasActivePendingUnsignedSteer(
  entries: ProvenanceConversationSnapshot['pendingUnsignedSteers'],
  activeTurnKey: string | undefined,
): boolean {
  if (!Array.isArray(entries) || entries.length === 0) return false
  const key = activeTurnKey?.trim()

  return !key || entries.some((entry) => !entry.turnKey || entry.turnKey === key)
}

function conversationMatchesOwner(
  conv: ProvenanceConversationSnapshot | null | undefined,
  ownerUserId: string,
  reqId: string,
  expectedTeamId: string | null | undefined,
): boolean {
  if (!conv || conv.archivedAt || conv.userId !== ownerUserId) return false
  const ctx = conv.claudeCodePreviewContext

  if (!contextMatchesDirectTurn(ctx, reqId)) return false
  if (hasActivePendingUnsignedSteer(conv.pendingUnsignedSteers, ctx?.activeTurnKey)) return false
  if (expectedTeamId && conv.teamId !== expectedTeamId) return false
  const rawSource = conv.metadata?.source?.trim().toLowerCase()

  return !rawSource || DIRECT_APP_SOURCES.has(rawSource)
}

function hasPositiveDirectOwnerProof(
  input: ResolveProvenanceInput,
  actorUserId: string,
  origin: AutomationProvenanceOrigin | null,
): boolean {
  if (origin || input.humanTurn !== true || actorUserId !== input.ownerUserId) return false
  if (input.tokenProvenance !== 'owner_direct') return false
  const reqId = typeof input.ownerRequestId === 'string' ? input.ownerRequestId.trim() : ''

  return (
    reqId.length > 0 &&
    conversationMatchesOwner(input.conversation, input.ownerUserId, reqId, input.expectedTeamId)
  )
}

export function resolveConnectorProvenance(input: ResolveProvenanceInput): ResolvedProvenance {
  const origin = detectAutomationOrigin(input)
  const botTitle = resolveBotLabel(
    input.botSessionId ?? input.conversation?.sessionId,
    input.trustedBotLabel,
  )
  const actorUserId = typeof input.actorUserId === 'string' ? input.actorUserId.trim() : ''

  if (actorUserId && actorUserId !== input.ownerUserId) {
    const email = sanitizeProvenanceLabel(input.actorVerifiedEmail, '')
    const verifiedId = email || `id:${shortStableId(actorUserId) || 'unknown'}`
    const displayName = sanitizeProvenanceLabel(input.actorDisplayName, verifiedId)

    return {
      kind: 'third_party',
      actorUserId,
      displayName,
      verifiedId,
      botTitle,
      ...(origin ? { origin } : {}),
    }
  }
  if (hasPositiveDirectOwnerProof(input, actorUserId, origin)) return { kind: 'owner_direct' }

  return { kind: 'automation', origin: origin ?? 'trigger', botTitle }
}

function trustedBotTitleFor(
  conv: ProvenanceConversationSnapshot | null | undefined,
): string | null {
  if (!conv || conv.kind === 'channel' || conv.avatar == null || conv.titleSetByAgent) return null

  return typeof conv.title === 'string' && conv.title.trim() ? conv.title : null
}

export async function resolveProvenanceForClaims(
  claims: ProvenanceClaims,
): Promise<ResolvedProvenance> {
  const conversation = await getConversationBySessionId(claims.sid).catch(() => null)
  const botConv =
    claims.botId && claims.botId !== claims.sid
      ? await getConversationBySessionId(claims.botId).catch(() => null)
      : conversation
  const actor =
    claims.sub !== claims.own ? await getNuphosUserById(claims.sub).catch(() => null) : null

  return resolveConnectorProvenance({
    ownerUserId: claims.own,
    actorUserId: claims.sub,
    actorDisplayName: actor?.name ?? actor?.username ?? null,
    actorVerifiedEmail: actor?.email ?? null,
    humanTurn: claims.hum === true,
    actorChainSub: claims.act?.sub ?? null,
    expectedTeamId: claims.tid,
    tokenProvenance: claims.prv ?? null,
    ownerRequestId: claims.req ?? null,
    conversation,
    botSessionId: claims.botId ?? claims.sid,
    trustedBotLabel: trustedBotTitleFor(botConv),
  })
}
