// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { insertTextIntoEditor } from '../../components/agent/panel/composerSerialize'
import { t } from '../../i18n'
import { useExcerptQuestionAvailable } from '../excerpt-question/useExcerptQuestionAvailable'
import { ExcerptQuestion } from '../excerpt-question/ExcerptQuestion'
import { ReopenTaskAtMark } from '../mark-unread/UnreadFromHere'

import { QuoteJumpContext, useScopedQuoteJump } from './jumpToMessage'
import { IndicatorQuote } from './indicatorQuote'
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
  teamId,
  composer,
  children,
}: {
  root: RefObject<HTMLDivElement | null>
  onBeforeJump: () => void
  tab: {
    sessionId: string
    title?: string
    messages: readonly { id: string }[]
    loadingEarlier?: boolean
    readOnly?: boolean
  }
  visible: boolean
  hasEarlier?: boolean
  onLoadEarlier?: () => void
  onQuote?: (quote: QuoteSelectionTarget) => void
  teamId?: string
  composer?: HTMLElement | null
  children: ReactNode
}) {
  const [excerpt, setExcerpt] = useState<QuoteSelectionTarget>()

  if (
    excerpt &&
    (!visible || tab.readOnly || !tab.messages.some(({ id }) => id === excerpt.messageId))
  )
    setExcerpt(undefined)
  const canAsk = useExcerptQuestionAvailable(visible && !tab.readOnly && Boolean(teamId))
  const closeExcerpt = () => {
    setExcerpt(undefined)
    root.current?.focus({ preventScroll: true })
  }
  const insert = (text: string) => {
    const editor = composer?.querySelector<HTMLDivElement>(
      'div[contenteditable="true"][role="textbox"]',
    )

    if (!editor) return
    setExcerpt(undefined)
    insertTextIntoEditor(editor, text, { appendToEnd: true })
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
  }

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
      <QuotePopover
        rootRef={root}
        active={visible && !tab.readOnly && !excerpt}
        onQuote={onQuote}
        onAskExcerpt={canAsk && composer ? setExcerpt : undefined}
      />
      {excerpt &&
        visible &&
        canAsk &&
        teamId &&
        composer &&
        tab.messages.some(({ id }) => id === excerpt.messageId) && (
          <ExcerptQuestion
            teamId={teamId}
            sessionId={tab.sessionId}
            title={tab.title || t('Assistant')}
            excerpt={excerpt}
            onClose={closeExcerpt}
            onInsert={insert}
          />
        )}
    </QuoteJumpContext.Provider>
  )
}
