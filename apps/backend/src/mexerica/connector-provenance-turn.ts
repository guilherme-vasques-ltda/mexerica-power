// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Turn-level provenance classification minted immutably into conversation JWTs (MEP-900).
import { normalizeConversationTriggerRun } from '@/lib/agent/conversation-trigger-run'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'
import { SCHEDULED_WORK_SENDER } from '@/lib/agent/message-system-sender'

import { personsOwnTurn } from './turn-human'

import type { AutomationProvenanceOrigin, TokenProvenance } from './connector-provenance-format'
import type { ConversationTriggerRunKind } from '@/lib/agent/conversation-trigger-run'
import type { AgentConversation } from '@/lib/agent/db'
import type { PendingUserMessage } from '@/lib/agent/pending-messages'
import type { UIMessage } from 'ai'

export type ProvenanceConversationSnapshot = Pick<
  Partial<AgentConversation>,
  | 'sessionId'
  | 'userId'
  | 'teamId'
  | 'archivedAt'
  | 'kind'
  | 'title'
  | 'titleSetByAgent'
  | 'avatar'
  | 'external'
  | 'delegation'
  | 'webhookId'
  | 'claudeCodePreviewContext'
  | 'pendingUnsignedSteers'
> & { metadata?: { source?: string; trigger?: unknown } | null }

export type TurnProvenanceArgs = {
  userId: string
  actorUserId?: string
  origin: 'user' | 'trigger'
  humanTurn?: boolean
  signedIn?: boolean
  resume?: unknown
  queued?: { id: string; chat?: { signedIn?: true } }
  scheduledTriggerId?: string
  channelTurn?: boolean
  slackThread?: { teamId: string; channelId: string; threadTs: string }
  turnSource?: string
  triggerKind?: ConversationTriggerRunKind
}

export const DIRECT_APP_SOURCES = new Set(['app', 'nuphos', 'desktop', 'web', 'mobile'])
const EXTERNAL_CHANNEL_PREFIXES = ['slack', 'discord', 'whatsapp', 'telegram', 'lark'] as const

export function originFromSource(source: string | undefined): AutomationProvenanceOrigin | null {
  if (!source) return null
  const normalized = source.trim().toLowerCase()

  if (DIRECT_APP_SOURCES.has(normalized)) return null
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
  if (['delegation', 'create_thread', 'agent.thread', 'mcp'].includes(normalized)) {
    return 'delegation'
  }
  if (
    normalized === 'external_channel' ||
    EXTERNAL_CHANNEL_PREFIXES.some((p) => normalized === p || normalized.startsWith(`${p}.`))
  )
    return 'external_channel'

  return 'trigger'
}

function isReminderMessage(message: { metadata?: unknown }): boolean {
  const meta = parseMessageMetadata(message.metadata)

  return (
    meta?.source === 'agent.resource' &&
    meta.sender.type === 'system' &&
    meta.sender.id.startsWith(SCHEDULED_WORK_SENDER)
  )
}

function messageExternalOrigin(
  messages: readonly { id: string; metadata?: unknown }[],
): AutomationProvenanceOrigin | null {
  if (messages.some(isReminderMessage)) return 'reminder_task'
  for (const message of messages) {
    const source = parseMessageMetadata(message.metadata)?.source

    if (source && source !== 'nuphos') {
      const origin = originFromSource(source)

      if (origin) return origin
    }
  }

  return null
}

function isWebhookTurn(
  args: TurnProvenanceArgs,
  conversation: ProvenanceConversationSnapshot | null,
  sourceOrigin: AutomationProvenanceOrigin | null,
): boolean {
  const triggerRun = normalizeConversationTriggerRun(conversation?.metadata)

  return (
    args.triggerKind === 'webhook' ||
    triggerRun?.kind === 'webhook' ||
    Boolean(conversation?.webhookId) ||
    sourceOrigin === 'webhook'
  )
}

function isExternalChannelTurn(
  args: TurnProvenanceArgs,
  conversation: ProvenanceConversationSnapshot | null,
  sourceOrigin: AutomationProvenanceOrigin | null,
  messageOrigin: AutomationProvenanceOrigin | null,
): boolean {
  return (
    Boolean(args.channelTurn) ||
    Boolean(args.slackThread) ||
    Boolean(conversation?.external) ||
    conversation?.kind === 'channel' ||
    sourceOrigin === 'external_channel' ||
    messageOrigin === 'external_channel'
  )
}

function isTriggerTurn(
  args: TurnProvenanceArgs,
  conversation: ProvenanceConversationSnapshot | null,
  sourceOrigin: AutomationProvenanceOrigin | null,
): boolean {
  return (
    args.origin === 'trigger' ||
    Boolean(args.scheduledTriggerId) ||
    Boolean(normalizeConversationTriggerRun(conversation?.metadata)) ||
    sourceOrigin === 'trigger'
  )
}

function hasDirectOwnerMessage(
  args: TurnProvenanceArgs,
  inputs: readonly UIMessage[],
  carried: readonly PendingUserMessage[],
): boolean {
  if (
    args.signedIn !== true ||
    args.humanTurn !== true ||
    Boolean(args.resume) ||
    args.origin !== 'user' ||
    (args.actorUserId ?? args.userId) !== args.userId ||
    carried.length > 0
  ) {
    return false
  }
  const last = inputs.at(-1)

  return Boolean(last?.role === 'user' && last.id)
}

/** Returns the server-generated active execution ID bound to a direct signed-in owner turn. */
export function resolveTurnOwnerRequestId(
  args: TurnProvenanceArgs,
  inputs: readonly UIMessage[],
  carried: readonly PendingUserMessage[],
  requestId: string,
): string | undefined {
  const trimmedReq = requestId.trim()

  return trimmedReq && hasDirectOwnerMessage(args, inputs, carried) ? trimmedReq : undefined
}

function isDirectOwnerTurn(
  args: TurnProvenanceArgs,
  conversation: ProvenanceConversationSnapshot | null,
  inputs: readonly UIMessage[],
  carried: readonly PendingUserMessage[],
): boolean {
  if (!conversation || conversation.archivedAt || conversation.userId !== args.userId) return false
  if (!hasDirectOwnerMessage(args, inputs, carried)) return false
  if (originFromSource(conversation.metadata?.source) !== null) return false

  return personsOwnTurn(
    args,
    inputs.map((m) => m.id),
  )
}

/** Computes the immutable provenance claim minted into a turn's conversation JWT. */
export function resolveTurnProvenanceToken(
  args: TurnProvenanceArgs,
  conversation: ProvenanceConversationSnapshot | null,
  inputs: readonly UIMessage[],
  carried: readonly PendingUserMessage[],
): TokenProvenance {
  const messageOrigin = messageExternalOrigin([...inputs, ...carried])
  const sourceOrigin = originFromSource(args.turnSource)

  if (isWebhookTurn(args, conversation, sourceOrigin)) return 'webhook'
  if (messageOrigin === 'reminder_task' || sourceOrigin === 'reminder_task') return 'reminder_task'
  if (isTriggerTurn(args, conversation, sourceOrigin)) return 'trigger'
  if (isExternalChannelTurn(args, conversation, sourceOrigin, messageOrigin)) {
    return 'external_channel'
  }
  if (conversation?.delegation || sourceOrigin === 'delegation' || messageOrigin === 'delegation') {
    return 'delegation'
  }

  return isDirectOwnerTurn(args, conversation, inputs, carried) ? 'owner_direct' : 'trigger'
}
