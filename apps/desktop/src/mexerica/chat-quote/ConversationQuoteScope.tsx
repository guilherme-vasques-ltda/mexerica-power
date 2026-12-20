import { QuoteJumpContext, useScopedQuoteJump } from './jumpToMessage'
import { QuotePopover } from './QuotePopover'

import type { QuoteSelectionTarget } from './contract'
import type { ReactNode, RefObject } from 'react'

/** A task conversation's quoting: the selection popover and jumps back to a quoted message. */
export function ConversationQuoteScope({
  root,
  onBeforeJump,
  tab,
  visible,
  hasEarlier,
  onLoadEarlier,
  onQuote,
  children,
}: {
  root: RefObject<HTMLDivElement | null>
  onBeforeJump: () => void
  tab: { messages: readonly unknown[]; loadingEarlier?: boolean; readOnly?: boolean }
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
      {children}
      <QuotePopover
        rootRef={root}
        active={visible && !tab.readOnly && Boolean(onQuote)}
        onQuote={onQuote}
      />
    </QuoteJumpContext.Provider>
  )
}
