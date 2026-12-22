// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { callJson, teamQuery } from './http'

import type { MarkedReadState } from '../../shared/mexerica/mark-unread'

export type ConversationReadState = MarkedReadState

export async function markConversationRead(
  sessionId: string,
  seq: number,
  teamId?: string,
  /** Mexerica (MEP-1774): the unread mark this device knew of; a newer one stays. */
  markVersion?: number,
): Promise<ConversationReadState> {
  return callJson<ConversationReadState>(
    'POST',
    `/agent/conversations/${encodeURIComponent(sessionId)}/read${teamQuery(teamId)}`,
    { seq, markVersion },
  )
}
