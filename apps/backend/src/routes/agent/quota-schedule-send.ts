// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { buildPendingUserMessage } from '@/lib/agent/pending-messages'

import { launchQueuedChatTurn } from './session-queue-turn'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { Schedule } from '@/mexerica/quota-schedule/store'
import type { ScheduledSend } from '@/mexerica/quota-schedule/worker'
import type { UIMessage } from 'ai'

export async function launchQuotaSchedule(
  conversation: AgentConversation,
  schedule: Schedule,
  release: () => void,
  send: ScheduledSend,
) {
  const { attempt, messageId, text, actorUserId, locale } = schedule

  if (!text || !attempt) throw new Error('Scheduled message delivery is missing its claim or text')
  const metadata = await createMessageMetadata(actorUserId, 'nuphos')
  const message: UIMessage = {
    id: messageId,
    role: 'user',
    parts: [{ type: 'text', text }],
    metadata,
  }
  const item = {
    ...buildPendingUserMessage({ renderedText: text, source: 'app', actorUserId, metadata }),
    id: messageId,
    chat: { message, streamId: `quota-${attempt}`, locale, localTools: false },
  }

  await launchQueuedChatTurn(conversation, item, release, true, send)
}
