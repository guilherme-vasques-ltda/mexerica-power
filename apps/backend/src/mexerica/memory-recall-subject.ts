import { z } from 'zod'

import { agentMessages } from '@/lib/agent/db/shared'
import { parseMessageMetadata } from '@/lib/agent/message-metadata'

type Message = { role: string; metadata?: unknown; parts: unknown[] }

const APPROVAL_FOLLOW_UP = /^e quem (?:aprova|autoriza)\?$/iu
const CAMPAIGN =
  /^(?:Sobre a campanha|Vamos falar da campanha|Estamos falando da campanha) (\p{Lu}[\p{L}\p{M}]{2,23})[.!?]?$/u
const stamp = z.iso.datetime()

function ownText(message: Message, userId: string) {
  const source = parseMessageMetadata(message.metadata)
  const [part] = message.parts
  const raw = message.metadata as { sourceSessionId?: unknown } | null | undefined

  if (
    message.role !== 'user' ||
    source?.source !== 'nuphos' ||
    source.sender.type !== 'user' ||
    source.sender.id !== userId ||
    source.sender.removed ||
    source.sender.onBehalfOf ||
    raw?.sourceSessionId ||
    source.cliTokenId ||
    source.unattested ||
    source.replyTo ||
    source.askedFrom ||
    source.askedByOthers ||
    source.guest ||
    source.requestId ||
    message.parts.length !== 1 ||
    !part ||
    typeof part !== 'object' ||
    !('type' in part) ||
    part.type !== 'text' ||
    !('text' in part) ||
    typeof part.text !== 'string' ||
    part.text.length > 100 ||
    !stamp.safeParse(source.sentAt).success
  )
    return

  return { text: part.text.normalize('NFC').trim(), sentAt: Date.parse(source.sentAt) }
}

/** Keep the original question for meaning. Read only the immediately previous human turn. */
export async function recallSubject(
  current: Message & { id: string },
  { userId, sessionId }: { userId: string; sessionId: string },
) {
  const question = ownText(current, userId)

  if (!question || !APPROVAL_FOLLOW_UP.test(question.text)) return
  const previous = await agentMessages().findOne(
    { userId, sessionId, role: 'user', messageId: { $ne: current.id } },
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
      sort: { index: -1 },
      timeoutMS: 50,
    },
  )

  if (
    previous?.moderationRemovedAt ||
    previous?.textRemovedAt ||
    previous?.turnKind ||
    previous?.origin ||
    previous?.turnOrigin
  )
    return
  const from = previous && ownText(previous, userId)

  if (!from || from.sentAt >= question.sentAt) return

  return CAMPAIGN.exec(from.text)?.[1]
}
