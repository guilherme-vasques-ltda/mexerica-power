// Original code for Mexerica (MEP-1759).
// A Bot's chat answers for the artifacts it shows, as a Task's message list does.
import { useState, useSyncExternalStore } from 'react'

import { useOpenRequestedArtifact } from '../../components/agent/artifacts/useSessionArtifacts'
import { t } from '../../i18n'
import { requestedArtifactTicket, subscribeSessionArtifacts } from '../../lib/sessionArtifacts'

import { useRevealRequestedArtifact } from './useRevealRequestedArtifact'

import type { OpenLink } from '../../components/agent/panel/LocalUrlChip'

/** The last request made for this chat: the chat reads its cards again for each one. */
export function useLatestArtifactRequest(sessionId: string): number {
  const ticket = useSyncExternalStore(subscribeSessionArtifacts, () =>
    requestedArtifactTicket(sessionId),
  )
  const [latest, setLatest] = useState(ticket)

  if (ticket && ticket !== latest) setLatest(ticket)

  return latest
}

export function useBotChatRequestedArtifact({
  teamId,
  channelId,
  messages,
  reading,
  streaming,
  open,
}: {
  teamId: string
  channelId: string
  messages: readonly unknown[]
  /** The cards, or the permission to read them, are still on the way. */
  reading: boolean
  streaming: boolean
  open: OpenLink | undefined
}) {
  useOpenRequestedArtifact(channelId, teamId, open)
  useRevealRequestedArtifact({
    sessionId: channelId,
    messages,
    streaming,
    loadingEarlier: reading,
    // Only the latest turns are read: there is no earlier page to ask for.
    hasEarlier: false,
    loadEarlier: () => {},
    canOpen: Boolean(open),
    hint: t('The chat couldn’t load it. Try again, or ask the Bot to show it again.'),
  })
}
