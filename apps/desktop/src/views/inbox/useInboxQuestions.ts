// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useAgentSessions } from '../../components/sidebar/agentSessions.ts'
import { isBotRow, useAgentAvatarPicks } from '../../lib/agentAvatarChoices.ts'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates.ts'

import { botAbove, inboxQuestions } from './inboxItems.ts'
import { inboxListingTruncated } from './inboxListing.ts'
import { useAnsweredOnDevice, useInboxListing } from './useInbox.ts'

import type { InboxQuestion } from './inboxItems.ts'

/**
 * The Inbox's rows, as the sidebar's list and the Inbox page both show them; null while loading.
 * With `snoozed`, the questions set aside instead, which the sidebar lists below them.
 */
export function useInboxQuestions(
  teamId: string,
  reloadKey?: unknown,
  snoozed = false,
): InboxQuestion[] | null {
  return useInboxQuestionList(teamId, reloadKey, snoozed).rows
}

export function useInboxQuestionList(teamId: string, reloadKey?: unknown, snoozed = false) {
  const query = useInboxListing(teamId, reloadKey)
  const listing = query.data
  const onDevice = useAnsweredOnDevice()
  // The sidebar's chats hold the parents a waiting task hangs under, up to its Bot.
  const chats = useAgentSessions(teamId).data ?? []
  const picks = useAgentAvatarPicks()
  const states = useAgentRuntimeStates()

  if (!listing) return { query, rows: null, truncated: false }
  const byId = new Map([...chats, ...listing].map((row) => [row.sessionId, row]))

  const rows = inboxQuestions(
    listing,
    onDevice,
    (conversation) =>
      botAbove(conversation, byId, (row) => isBotRow(row, picks.get(row.sessionId))),
    {
      snoozed,
      approvals: {
        // Only a Bot's approvals are answered from outside its panel.
        conversations: chats.filter((row) => isBotRow(row, picks.get(row.sessionId))),
        states,
      },
    },
  )

  return { query, rows, truncated: inboxListingTruncated(listing) }
}
