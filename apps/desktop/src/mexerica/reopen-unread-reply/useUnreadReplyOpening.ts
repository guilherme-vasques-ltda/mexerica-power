import { useCallback, useLayoutEffect, useRef, useState } from 'react'

import { isHeld, visitedFrom } from '../mark-unread/visits'

import type { RefObject } from 'react'

type Position = { messageId: string; index: number }
type Visit = {
  sessionId: string
  position: Position
  intent: number
  pinned: boolean
  requestedBefore?: number
}

const MAX_BACK_PAGES = 5

export function useUnreadReplyOpening({
  sessionId,
  root,
  intent,
  blocked,
  messages,
  historyBaseIndex,
  loadingEarlier,
  onLoadEarlier,
  lockScrollToHistory,
}: {
  sessionId: string
  root: RefObject<HTMLDivElement | null>
  intent: RefObject<number>
  blocked: boolean
  messages: readonly { id: string }[]
  historyBaseIndex: number
  loadingEarlier: boolean
  onLoadEarlier?: () => void
  lockScrollToHistory: () => void
}) {
  const visit = useRef<Visit | null>(null)
  const [revision, setRevision] = useState(0)
  const pageCount = useRef(0)
  const capture = useCallback(() => {
    visit.current = null
    pageCount.current = 0
    const openingIntent = intent.current

    return (position?: Position) => {
      if (!position || intent.current !== openingIntent) return
      visit.current = { sessionId, position, intent: openingIntent, pinned: false }
      setRevision((current) => current + 1)
    }
  }, [intent, sessionId])

  const isCurrent = useCallback(
    (opening: Visit) =>
      visit.current === opening &&
      opening.sessionId === sessionId &&
      opening.intent === intent.current &&
      !isHeld(sessionId) &&
      !visitedFrom(sessionId),
    [intent, sessionId],
  )

  useLayoutEffect(() => {
    const opening = visit.current
    const el = root.current

    if (!opening || !el) return
    if (blocked || !isCurrent(opening)) {
      visit.current = null

      return
    }
    const target = el.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(opening.position.messageId)}"]:not([data-chat-fold-anchor])`,
    )

    if (!target) {
      if (
        opening.position.index < historyBaseIndex &&
        !loadingEarlier &&
        onLoadEarlier &&
        opening.requestedBefore !== historyBaseIndex &&
        pageCount.current < MAX_BACK_PAGES
      ) {
        opening.requestedBefore = historyBaseIndex
        pageCount.current += 1
        onLoadEarlier()
      }

      return
    }
    if (!opening.pinned) {
      lockScrollToHistory()
      opening.intent = intent.current
      opening.pinned = true
    }
    const align = () => {
      if (!isCurrent(opening) || !target.isConnected) return
      const top = el.scrollTop + target.getBoundingClientRect().top - el.getBoundingClientRect().top

      el.scrollTo({ top: top - 16, behavior: 'instant' })
    }

    align()
    const sizes = new ResizeObserver(align)

    sizes.observe(el)
    if (target.parentElement) sizes.observe(target.parentElement)

    return () => sizes.disconnect()
  }, [
    blocked,
    historyBaseIndex,
    intent,
    isCurrent,
    loadingEarlier,
    lockScrollToHistory,
    messages,
    onLoadEarlier,
    revision,
    root,
  ])

  const isAnchoring = () => {
    const opening = visit.current

    return Boolean(!blocked && opening?.pinned && isCurrent(opening))
  }

  return { capture, isAnchoring }
}
