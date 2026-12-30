import { inboxQuestions } from '../../views/inbox/inboxItems.ts'

import type { PendingQuestionIndicator } from '../../../shared/mexerica/question-indicator.ts'
import type { AgentConversation } from '../../api/agent-types.ts'

/** Uses just the Inbox's questions, so tasks, reminders and tool approval rows cannot count. */
export function pendingQuestionIndicator(
  listing: readonly AgentConversation[],
  answered: ReadonlyMap<string, number>,
  owner: string,
  teamId: string,
  now?: number,
): PendingQuestionIndicator | null {
  const rows = inboxQuestions(listing, answered, undefined, { now })
  const first = rows[0]

  if (!first) return null

  return {
    count: rows.length,
    owner,
    teamId,
    sessionId: first.conversation.sessionId,
    questionId: first.request.id,
  }
}
