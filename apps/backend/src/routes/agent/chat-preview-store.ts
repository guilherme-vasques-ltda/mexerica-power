// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Saves the messages of a preview turn, however it ended, in its conversation.
import { appendTranscriptMessages } from '@/lib/agent/db'

import { getFirstTranscriptMessage } from './transcript'

import type { uiMessagesToTranscript } from './transcript'

type StoredTurn = Record<
  'sessionId' | 'teamId' | 'userId' | 'firstMessage' | 'locale' | 'provider',
  string
>

export function storeTurn(turn: StoredTurn, messages: ReturnType<typeof uiMessagesToTranscript>) {
  return appendTranscriptMessages({
    sessionId: turn.sessionId,
    userId: turn.userId,
    teamId: turn.teamId,
    title: '',
    firstMessage: getFirstTranscriptMessage(messages, turn.firstMessage || 'New chat'),
    messages,
    locale: turn.locale,
    provider: turn.provider,
    preserveTitle: true,
  })
}
