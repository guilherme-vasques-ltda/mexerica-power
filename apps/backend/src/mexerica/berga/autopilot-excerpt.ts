// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { parseMessageMetadata } from '@/lib/agent/message-metadata'

import { clip, messageText, record } from './history-parts'

import type { AgentMessage } from '@/lib/agent/db/shared'
import type { UIMessage } from 'ai'

const EXCERPT_CHARS = 500

export type ExcerptLine = { role: 'user' | 'assistant'; text: string }

export const INTERRUPTED_REASONS = [
  'timeout',
  'connection-lost',
  'runtime-restarted',
  'rate-limited',
  'error',
  'unknown',
] as const
export type InterruptedReason = (typeof INTERRUPTED_REASONS)[number]

export type InterruptionState = {
  cancelled: boolean
  interrupted: boolean
  reason?: InterruptedReason
}

/** Restricts raw interruption text to a closed allowlist so untrusted strings never enter trusted prompt fields. */
export function normalizeInterruptedReason(raw: string): InterruptedReason {
  const lower = raw.trim().toLowerCase()

  if (!lower) return 'unknown'
  if (lower.includes('timeout') || lower.includes('timed out')) return 'timeout'
  if (lower.includes('connection-lost') || lower.includes('socket') || lower.includes('disconnect'))
    return 'connection-lost'
  if (lower.includes('restart')) return 'runtime-restarted'
  if (lower.includes('rate') || lower.includes('usage') || lower.includes('limit'))
    return 'rate-limited'
  if (lower.includes('error') || lower.includes('fail')) return 'error'

  return 'unknown'
}

export function inspectInterruption(parts: unknown[]): InterruptionState {
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = record(parts[i])

    if (part?.type !== 'turn-interrupted') continue
    const reason = typeof part.reason === 'string' ? part.reason.trim() : ''

    if (reason === 'cancelled') return { cancelled: true, interrupted: false }

    return {
      cancelled: false,
      interrupted: true,
      reason: normalizeInterruptedReason(reason),
    }
  }

  return { cancelled: false, interrupted: false }
}

/**
 * Only a verified human app message authored directly by the task's owner counts as a human turn.
 * Excludes agent.resource, agent.thread, bridge/channel posts, CLI/agent tokens and unverified legacy rows.
 */
export function isVerifiedOwnerHumanMessage(message: AgentMessage, ownerUserId: string): boolean {
  if (
    message.role !== 'user' ||
    !message.messageId ||
    message.userId !== ownerUserId ||
    message.origin ||
    message.turnOrigin ||
    message.turnKind
  ) {
    return false
  }
  const meta = parseMessageMetadata(message.metadata)

  if (!meta) return false

  return (
    meta.source === 'nuphos' &&
    meta.sender.type === 'user' &&
    meta.sender.id === ownerUserId &&
    !meta.sender.onBehalfOf &&
    !meta.cliTokenId &&
    !meta.unattested &&
    !meta.sourceSessionId
  )
}

/** Sanitized plain-text excerpt from recent messages; omits raw tool calls and files. */
export function buildExcerpt(
  messages: AgentMessage[],
  ownerUserId: string,
): {
  lastHumanMessageId: string
  humanAt: Date
  interruption: InterruptionState
  excerpt: ExcerptLine[]
} | null {
  const last = messages.at(-1)

  if (last?.role !== 'assistant') return null
  const interruption = inspectInterruption(last.parts)

  if (interruption.cancelled) return null
  const lastInput = [...messages].reverse().find((message) => message.role !== 'assistant')

  if (!lastInput || !isVerifiedOwnerHumanMessage(lastInput, ownerUserId)) return null
  const excerpt: ExcerptLine[] = []

  for (const message of messages) {
    if (message.role !== 'assistant' && !isVerifiedOwnerHumanMessage(message, ownerUserId)) continue
    const plain = clip(
      messageText({
        id: message.messageId,
        role: message.role,
        parts: message.parts,
      } as UIMessage),
      EXCERPT_CHARS,
    )

    if (plain) excerpt.push({ role: message.role, text: plain })
    else if (message === last && interruption.interrupted) {
      excerpt.push({
        role: 'assistant',
        text: `[Turn interrupted: ${interruption.reason ?? 'unknown'}]`,
      })
    }
  }

  if (!excerpt.length) return null

  return {
    lastHumanMessageId: lastInput.messageId,
    humanAt: lastInput.createdAt,
    interruption,
    excerpt,
  }
}
