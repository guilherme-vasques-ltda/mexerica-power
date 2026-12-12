import { useMemo } from 'react'

import { setSidebarMode } from '../../components/sidebar/sidebarModeStore'
import { selectInboxQuestion } from '../../views/inbox/inboxSelection'
import { useInboxQuestions } from '../../views/inbox/useInboxQuestions'

import { matchInbox } from './inboxMatch'

import type { InboxQuestion } from '../../views/inbox/inboxItems'

/** The Inbox's open questions the search finds, none while it is off, loading or has no query. */
export function useInboxMatches(teamId: string, query: string, on: boolean): InboxQuestion[] {
  const rows = useInboxQuestions(teamId)

  return useMemo(() => (on ? matchInbox(rows ?? [], query) : []), [on, rows, query])
}

/** Opens the Inbox on the question: the sidebar's page is the Inbox's, and it is the one shown. */
export function openInboxQuestion(
  teamId: string,
  question: InboxQuestion,
  openInbox: (id: string) => void,
) {
  setSidebarMode(teamId, 2)
  selectInboxQuestion(teamId, question.request.id)
  openInbox('team.inbox')
}
