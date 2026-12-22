import { AppError } from '@/lib/errors'

import { rewoundMessages } from './store'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { UIMessage } from 'ai'

/**
 * What a client sends without the messages a rewind took out: an app still showing them (another
 * device, an older version) must not hand them back to the Bot or to the transcript.
 */
export async function withoutRewoundMessages(
  messages: UIMessage[],
  conversation: Pick<AgentConversation, 'sessionId' | 'mexericaRewinds'> | null,
  attaching: boolean,
): Promise<UIMessage[]> {
  if (!conversation?.mexericaRewinds?.length || messages.length === 0) return messages
  const rows = await rewoundMessages()
    .find(
      {
        sessionId: conversation.sessionId,
        messageId: { $in: messages.map((message) => message.id) },
      },
      { projection: { messageId: 1 } },
    )
    .toArray()

  if (rows.length === 0) return messages
  const gone = new Set(rows.map((row) => row.messageId))
  const last = messages.at(-1)

  if (!attaching && last && gone.has(last.id))
    throw new AppError(
      409,
      'conversation_rewound',
      'This conversation was rewound to before this message. Reload it and try again.',
    )

  return messages.filter((message) => !gone.has(message.id))
}
