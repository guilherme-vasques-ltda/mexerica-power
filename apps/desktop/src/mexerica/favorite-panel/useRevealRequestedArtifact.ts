// Original code for Mexerica (MEP-1759).
import { useEffect, useRef, useSyncExternalStore } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import {
  dropRequestedArtifacts,
  requestedArtifactTicket,
  subscribeSessionArtifacts,
} from '../../lib/sessionArtifacts'
import { MAX_EARLIER_REVEAL_PAGES } from '../search/messageNavigation'

import { useConversationOnScreen } from './onScreen'

/**
 * An artifact a link asked for may sit in messages that are not loaded yet:
 * load a few earlier pages, then say so instead of leaving the click unanswered.
 */
export function useRevealRequestedArtifact({
  sessionId,
  messages,
  streaming,
  loadingEarlier,
  hasEarlier,
  loadEarlier,
  canOpen = true,
  hint,
}: {
  sessionId: string
  messages: readonly unknown[]
  streaming: boolean
  loadingEarlier: boolean
  hasEarlier: boolean
  loadEarlier: () => void
  /** False in a view that cannot open anything beside itself. */
  canOpen?: boolean
  /** What to say under the title; by default, how to reach a card further up. */
  hint?: string
}) {
  const onScreen = useConversationOnScreen()
  const ticket = useSyncExternalStore(subscribeSessionArtifacts, () =>
    requestedArtifactTicket(sessionId),
  )
  const progress = useRef({ ticket: 0, pages: 0, told: false })
  const load = useRef(loadEarlier)

  useEffect(() => {
    load.current = loadEarlier
  })
  useEffect(() => {
    // Read again: the chat may have opened it just before this effect.
    const asked = requestedArtifactTicket(sessionId)

    if (!asked || loadingEarlier || !canOpen || !onScreen) return
    if (progress.current.ticket !== asked) {
      progress.current = { ticket: asked, pages: 0, told: false }
    }
    if (hasEarlier && progress.current.pages < MAX_EARLIER_REVEAL_PAGES) {
      progress.current.pages += 1
      load.current()

      return
    }
    if (!progress.current.told) {
      progress.current.told = true
      toast.error(
        t('Artifact not loaded'),
        hint ??
          t(
            'Open it from its card in the chat. Cards further up load once you scroll back to them.',
          ),
      )
    }
    // A running reply may still bring it, so the request stays until it ends.
    if (!streaming) dropRequestedArtifacts(sessionId)
  }, [ticket, sessionId, messages, streaming, loadingEarlier, hasEarlier, canOpen, onScreen, hint])
}
