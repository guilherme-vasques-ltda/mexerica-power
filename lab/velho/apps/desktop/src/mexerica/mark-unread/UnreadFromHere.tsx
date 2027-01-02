import { useContext, useEffect, useRef } from 'react'

import { t } from '../../i18n'
import { unreadFrom, useUnreadMarks } from '../../lib/agentUnreadSessions'
import { QuoteJumpContext } from '../chat-quote/jumpToMessage'

import { reopenDone, reopenTarget } from './visits'

/** The line above the reply a conversation is unread from: it says where the highlight came from. */
export function UnreadFromHere({ sessionId, messageId }: { sessionId: string; messageId: string }) {
  const here = useUnreadMarks(() => unreadFrom(sessionId) === messageId)

  if (!here) return null

  return (
    <div
      className="mb-2 flex items-center gap-2 text-[11.5px] text-secondary"
      data-unread-from-here=""
    >
      <span className="whitespace-nowrap">{t('Unread|message')}</span>
      <div className="h-px flex-1 bg-line-brand/60" aria-hidden />
    </div>
  )
}

/** Longer than the passes that take an opened Task to its end. */
const OPENED_MS = 200
/** How far back an opened Task reads for the reply before it stays at its end. */
const MAX_PAGES = 5

/** Takes an opened Task to the reply it was marked unread from. */
export function ReopenTaskAtMark({
  sessionId,
  messages,
  loading,
  onLoadEarlier,
}: {
  sessionId: string
  messages: readonly { id: string }[]
  loading: boolean
  /** Absent when nothing earlier is left to read. */
  onLoadEarlier?: () => void
}) {
  const target = useUnreadMarks(() => reopenTarget(sessionId))
  const jump = useContext(QuoteJumpContext)
  const pages = useRef(0)
  const found = messages.some(({ id }) => id === target)

  useEffect(() => {
    if (!target || loading || messages.length === 0) return
    if (!found && onLoadEarlier && pages.current < MAX_PAGES) {
      pages.current += 1
      onLoadEarlier()

      return
    }
    pages.current = 0
    const timer = window.setTimeout(() => {
      reopenDone(sessionId)
      if (found) jump?.(target)
    }, OPENED_MS)

    return () => window.clearTimeout(timer)
  }, [target, loading, found, messages.length, onLoadEarlier, jump, sessionId])

  return null
}
