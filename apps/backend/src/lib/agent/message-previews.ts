import { trustedAvatarURL } from '../identity/avatar-url'

import type { ChannelPostPreview, MessageMetadata } from './message-metadata'

const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value !== ''

const SENDER_TYPES = ['user', 'agent', 'system'] as const

export function parseChannelPost(value: unknown): ChannelPostPreview | undefined {
  const p = (value ?? {}) as Partial<ChannelPostPreview>
  const s = p.sender

  if (!nonEmpty(p.id) || typeof p.text !== 'string' || !Number.isInteger(p.more)) return undefined
  if (!s || !SENDER_TYPES.includes(s.type) || !nonEmpty(s.id) || typeof s.displayName !== 'string')
    return undefined

  return {
    id: p.id,
    sender: {
      type: s.type,
      id: s.id,
      displayName: s.displayName,
      ...(trustedAvatarURL(s.avatarURL) ? { avatarURL: s.avatarURL } : {}),
      ...(nonEmpty(s.agentRuntime) ? { agentRuntime: s.agentRuntime } : {}),
      ...(s.removed === true ? { removed: true as const } : {}),
    },
    text: p.text,
    more: Math.max(0, p.more!),
  }
}

export function answeredCardPreview(m: Partial<MessageMetadata>) {
  if (m.source !== 'agent.resource' || m.sender?.id !== 'nuphos:decision') return {}
  const card = m.answeredCard

  if (!Array.isArray(card?.options)) return {}
  if (
    !card.options.every(
      (row) => Array.isArray(row) && row.every((item) => typeof item === 'string'),
    )
  )
    return {}

  return {
    answeredCard: {
      ...(typeof card.body === 'string' ? { body: card.body } : {}),
      options: card.options,
      ...(Array.isArray(card.files) && {
        files: card.files.filter(
          (file) =>
            Number.isSafeInteger(file?.index) &&
            /^[0-9a-f]{24}$/u.test(file.groupId) &&
            typeof file.fileName === 'string',
        ),
      }),
      ...(typeof card.bergaSaidAt === 'string' ? { bergaSaidAt: card.bergaSaidAt } : {}),
    },
  }
}

type RemovedMarks = {
  sender?: { removed?: unknown; onBehalfOf?: { removed?: unknown } }
  replyTo?: { removed?: unknown }
}

/**
 * Mexerica (MEP-1272): keeps the server's mark on a person whose account was deleted and
 * anonymized, on the sender, the user an agent token acted for, and a quoted author.
 */
export function withRemovedMarks(raw: Partial<MessageMetadata>, parsed: MessageMetadata) {
  const marks = raw as RemovedMarks

  if (marks.sender?.removed === true) parsed.sender.removed = true
  if (marks.sender?.onBehalfOf?.removed === true && parsed.sender.onBehalfOf)
    parsed.sender.onBehalfOf.removed = true
  if (marks.replyTo?.removed === true && parsed.replyTo) parsed.replyTo.removed = true

  return parsed
}
