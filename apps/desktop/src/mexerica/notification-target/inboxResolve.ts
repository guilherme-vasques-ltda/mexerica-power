// Original clean-room implementation for Mexerica (MEP-1572).
import { TOOL_APPROVAL } from '../../views/inbox/inboxItems.ts'

import type { NotificationTarget } from '../../../shared/mexerica/notification-target.ts'
import type { InboxQuestion } from '../../views/inbox/inboxItems.ts'

export type InboxTarget = Extract<NotificationTarget, { kind: 'approval' | 'question' }>

export type InboxResolution =
  | { kind: 'waiting' }
  | { kind: 'inbox'; row: InboxQuestion; expired: boolean }
  | { kind: 'transcript' }

/**
 * Where an approval or question notification goes, among the rows the session already listed for that conversation:
 * its row in the Inbox, or the conversation when the Inbox does not have it. The id the
 * notification carries only picks among those rows; it is never asked of the server.
 */
export function resolveInboxTarget(
  rows: readonly InboxQuestion[] | null,
  target: InboxTarget,
  sessionId: string,
): InboxResolution {
  if (!rows) return { kind: 'waiting' }
  const row = rows.find(
    ({ request, conversation }) =>
      conversation.sessionId === sessionId &&
      (target.kind === 'approval'
        ? request.category === TOOL_APPROVAL && request.toolCallId === target.toolCallId
        : request.category !== TOOL_APPROVAL && request.id === target.toolCallId),
  )

  return row
    ? { kind: 'inbox', row, expired: Boolean(row.request.approvalTimedOut) }
    : { kind: 'transcript' }
}
