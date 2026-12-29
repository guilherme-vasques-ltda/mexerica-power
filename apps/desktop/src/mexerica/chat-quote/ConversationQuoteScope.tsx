import { ReopenTaskAtMark } from '../mark-unread/UnreadFromHere'

import { QuoteJumpContext, useScopedQuoteJump } from './jumpToMessage'
import { IndicatorQuote } from './indicatorQuote'
import { WikiQuotePopover } from '../wiki/WikiQuotePopover'

import type { QuoteSelectionTarget } from './contract'
import type { ReactNode, RefObject } from 'react'

/** A task conversation's quoting: the selection popover and jumps back to a quoted message. */
export function ConversationQuoteScope({
  root,
  teamId,
  onBeforeJump,
  tab,
  visible,
  hasEarlier,
  onLoadEarlier,
  onQuote,
  children,
}: {
  teamId?: string
  root: RefObject<HTMLDivElement | null>
  onBeforeJump: () => void
  tab: {
    sessionId: string
    messages: readonly { id: string }[]
    loadingEarlier?: boolean
    readOnly?: boolean
    isBot?: boolean
    unsaved?: boolean
    archived?: boolean
    slackThread?: unknown
  }
  visible: boolean
  hasEarlier?: boolean
  onLoadEarlier?: () => void
  onQuote?: (quote: QuoteSelectionTarget) => void
  children: ReactNode
}) {
  const jumpToQuoted = useScopedQuoteJump({
    scrollRootRef: root,
    onBeforeJump,
    hasEarlier,
    loadingEarlier: tab.loadingEarlier,
    onLoadEarlier,
    revision: tab.messages.length,
  })

  return (
    <QuoteJumpContext.Provider value={jumpToQuoted}>
      <ReopenTaskAtMark
        sessionId={tab.sessionId}
        messages={tab.messages}
        loading={tab.loadingEarlier === true}
        onLoadEarlier={hasEarlier ? onLoadEarlier : undefined}
      />
      <IndicatorQuote.Provider value={visible && !tab.readOnly ? onQuote : undefined}>
        {children}
      </IndicatorQuote.Provider>
      <WikiQuotePopover
        teamId={tab.isBot || tab.unsaved || tab.archived || tab.slackThread ? undefined : teamId}
        sessionId={tab.sessionId}
        rootRef={root}
        active={visible && !tab.readOnly}
        onQuote={onQuote}
      />
    </QuoteJumpContext.Provider>
  )
}
