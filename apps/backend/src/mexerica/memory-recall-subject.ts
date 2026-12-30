import { z } from 'zod'

import { agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'

import {
  followUpSubjectKind,
  recallFollowUpWords,
  subjectFromTurn,
  UNRESOLVED_RECALL_SUBJECT,
} from './memory-recall-language'

import type { MessageMetadata } from '@/lib/agent/message-metadata'

type Message = { role: string; metadata?: unknown; parts: unknown[] }

const MAX_AGE = 15 * 60_000
const MAX_PREVIOUS = 3
const stamp = z.iso.datetime()

function textOf(message: Message) {
  const parts = message.parts.flatMap((part) => {
    if (
      part &&
      typeof part === 'object' &&
      'type' in part &&
      part.type === 'text' &&
      'text' in part &&
      typeof part.text === 'string'
    )
      return [part.text]

    return []
  })
  const [text] = parts

  if (parts.length === 1 && text && text.length <= 280) return text.normalize('NFC').trim()
}

function ownTime(message: Message, userId: string) {
  const source = parseMessageMetadata(message.metadata)
  const raw = message.metadata as Partial<MessageMetadata> | null | undefined

  if (
    message.role !== 'user' ||
    source?.source !== 'nuphos' ||
    source.sender.type !== 'user' ||
    source.sender.id !== userId ||
    source.sender.removed ||
    raw?.sender?.onBehalfOf ||
    raw?.sourceSessionId ||
    raw?.cliTokenId ||
    raw?.unattested ||
    raw?.replyTo ||
    source.askedFrom ||
    source.askedByOthers ||
    source.mentions?.length ||
    source.botMentions?.length ||
    source.guest ||
    raw?.requestId ||
    message.parts.length !== 1 ||
    !stamp.safeParse(source.sentAt).success
  )
    return

  return Date.parse(source.sentAt)
}

const precedingMessages = async (userId: string, sessionId: string, messageId: string) =>
  agentMessages()
    .find(
      { userId, sessionId, role: 'user', messageId: { $ne: messageId } },
      {
        projection: {
          role: 1,
          parts: 1,
          metadata: 1,
          moderationRemovedAt: 1,
          textRemovedAt: 1,
          turnKind: 1,
          origin: 1,
          turnOrigin: 1,
        },
        timeoutMS: 50,
      },
    )
    .sort({ index: -1 })
    .limit(MAX_PREVIOUS)
    .toArray()

/** Recognized follow-ups abstain if the recent line of questions cannot be verified. */
export async function recallSubject(
  current: Message & { id: string },
  { userId, sessionId }: { userId: string; sessionId: string },
) {
  const text = textOf(current)

  if (!text) return
  const explicit = subjectFromTurn(text)

  if (!explicit && !recallFollowUpWords(text)) return
  const sentAt = ownTime(current, userId)

  if (sentAt === undefined) return UNRESOLVED_RECALL_SUBJECT
  if (explicit) return explicit
  const previous = await precedingMessages(userId, sessionId, current.id).catch(() => [])
  let newer = sentAt
  let expectedKind = followUpSubjectKind(text)

  for (const message of previous) {
    if (
      message.moderationRemovedAt ||
      message.textRemovedAt ||
      message.turnKind ||
      message.origin ||
      message.turnOrigin
    )
      return UNRESOLVED_RECALL_SUBJECT
    const from = ownTime(message, userId)
    const priorText = textOf(message)

    if (from === undefined || !priorText || from >= newer || sentAt - from > MAX_AGE)
      return UNRESOLVED_RECALL_SUBJECT
    if (!recallFollowUpWords(priorText)) {
      const subject = subjectFromTurn(priorText)

      if (subject && (!expectedKind || subject.startsWith(`${expectedKind} `))) return subject

      return UNRESOLVED_RECALL_SUBJECT
    }
    const priorKind = followUpSubjectKind(priorText)

    if (expectedKind && priorKind && expectedKind !== priorKind) return UNRESOLVED_RECALL_SUBJECT
    expectedKind ??= priorKind
    newer = from
  }

  return UNRESOLVED_RECALL_SUBJECT
}
