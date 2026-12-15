import { parseMessageMetadata } from '../../components/agent/panel/messageMetadata.ts'
import { textOf } from '../../components/channels/channelReply.ts'

import type { AgentMessageMetadata, AgentPersistedMessage } from '../../api'

/** The post a Bot's failed run left unanswered: the chat's latest, when a person wrote it. */
export function unansweredPost(
  messages: AgentPersistedMessage[],
  viewerId: string,
):
  | {
      id: string
      at: number
      resend?: string
      metadata: AgentMessageMetadata
    }
  | undefined {
  const last = messages.at(-1)
  const metadata = last && parseMessageMetadata(last.metadata)

  if (!last || metadata?.sender.type !== 'user') return undefined
  const text = textOf(last)
  // Only the viewer's own words are sent again: a file is more than its text.
  const own =
    metadata.sender.id === viewerId &&
    last.parts.every((part) => (part as { type?: unknown }).type === 'text')

  return {
    id: last.id,
    metadata,
    at: Date.parse(metadata.sentAt) || 0,
    ...(own && text ? { resend: text } : {}),
  }
}
