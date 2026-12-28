// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { wakeupTranscriptTail } from '../../../lib/runtimeWakeup.ts'
import { keepUnchanged } from '../../../mexerica/chat/keepUnchanged.ts'

import {
  fetchWakeupTranscriptTail,
  hasStoredReply,
  unconfirmedChatNotice,
} from './conversationCatchUp.ts'
import { fromPersistedMessages } from './persistence.ts'
import { CONVERSATION_TAIL_LIMIT } from './taskTranscript.ts'

import type { AgentConversationDetail } from '../../../api/agent-types.ts'
import type { ConversationRewind } from '../../../../shared/mexerica/rewind.ts'
import type { Message } from './model.ts'

const cutIds = (rewinds: ConversationRewind[] = []) => rewinds.map(({ id }) => id).join()

export async function readStoredReply<
  T extends {
    streaming: boolean
    historyBaseIndex?: number
    messages: Message[]
    error: string | null
    rewinds?: ConversationRewind[]
  },
>(options: {
  current: T
  readTab: () => T | undefined
  load: (
    tail: number,
  ) => Promise<
    Pick<AgentConversationDetail, 'messages' | 'messagesFirstIndex' | 'transcriptUpdatedAt'>
  >
  messageCount: number
  contentChanged: boolean
  manual: boolean
  /** What the server has set aside. When the tab knows of other cuts, the conversation was cut or
   *  restored since: what is loaded may no longer be in it. */
  rewinds?: ConversationRewind[]
}) {
  const { current, readTab, load, messageCount, contentChanged, manual, rewinds } = options
  const rewound = cutIds(rewinds) !== cutIds(current.rewinds)
  const tail =
    manual || rewound
      ? CONVERSATION_TAIL_LIMIT
      : wakeupTranscriptTail(
          messageCount,
          current.historyBaseIndex,
          current.messages.length,
          CONVERSATION_TAIL_LIMIT,
          contentChanged,
        )

  if (tail === 0) return null
  const fetched = await fetchWakeupTranscriptTail(readTab, load, tail, CONVERSATION_TAIL_LIMIT)

  if (!fetched) return null
  const { detail, latest } = fetched
  const serverTail = keepUnchanged(latest.messages, fromPersistedMessages(detail.messages))

  if (
    (manual || current.error === unconfirmedChatNotice()) &&
    !hasStoredReply(latest.messages, serverTail)
  )
    return { kind: 'no-reply' as const }
  const currentBase = latest.historyBaseIndex ?? 0
  const serverBase = detail.messagesFirstIndex ?? 0
  const retainedPrefixCount = Math.max(0, serverBase - currentBase)
  const keepPrefix =
    !rewound && retainedPrefixCount > 0 && latest.messages.length >= retainedPrefixCount

  return {
    kind: 'stored' as const,
    latest,
    revision: detail.transcriptUpdatedAt,
    transcript: {
      messages: keepPrefix
        ? [...latest.messages.slice(0, retainedPrefixCount), ...serverTail]
        : serverTail,
      historyBaseIndex: keepPrefix ? currentBase : serverBase,
      rewinds,
    },
  }
}

export async function readLatestMessages(
  sessionId: string,
  teamId: string | undefined,
  limit: number,
) {
  const { messages, firstIndex } = await window.api.agentGetConversationMessages(
    sessionId,
    { before: Number.MAX_SAFE_INTEGER, limit },
    teamId,
  )

  return { messages, messagesFirstIndex: firstIndex }
}
