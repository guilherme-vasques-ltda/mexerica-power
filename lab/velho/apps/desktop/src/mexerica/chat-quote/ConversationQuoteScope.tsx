// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { accountLeft, accountScoped } from '../../app/accountStorage'
import { insertTextIntoEditor } from '../../components/agent/panel/composerSerialize'
import { t } from '../../i18n'
import { getBroadcastMode, useBroadcastModeEnabled } from '../broadcast-mode/broadcastStore'
import { ConclusionImageDialog } from '../conclusion-image/ConclusionImageDialog'
import { conclusionImage } from '../conclusion-image/preference'
import { canWriteClipboardItems } from '../chat-ui/tableClipboard'
import { useExcerptQuestionAvailable } from '../excerpt-question/useExcerptQuestionAvailable'
import { ExcerptQuestion } from '../excerpt-question/ExcerptQuestion'
import { ReopenTaskAtMark } from '../mark-unread/UnreadFromHere'
import { useCapability } from '../projects/queries'
import { SelectedProject } from '../projects/SelectedProject'

import { QuoteJumpContext, useScopedQuoteJump } from './jumpToMessage'
import { IndicatorQuote } from './indicatorQuote'
import { WikiQuotePopover } from '../wiki/WikiQuotePopover'

import type { Message } from '../../components/agent/panel/model'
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
  userId,
  composer,
  children,
}: {
  teamId?: string
  root: RefObject<HTMLDivElement | null>
  onBeforeJump: () => void
  tab: {
    sessionId: string
    title?: string
    isBot?: boolean
    berga?: boolean
    messages: readonly Pick<Message, 'id' | 'parts'>[]
    loadingEarlier?: boolean
    readOnly?: boolean
    foreign?: boolean
    canStartSelectedProject?: boolean
    unsaved?: boolean
    archived?: boolean
    slackThread?: unknown
  }
  visible: boolean
  hasEarlier?: boolean
  onLoadEarlier?: () => void
  onQuote?: (quote: QuoteSelectionTarget) => void
  userId?: string
  composer?: HTMLElement | null
  children: ReactNode
}) {
  const [picked, setPicked] = useState<{
    scope: string
    quote: QuoteSelectionTarget
    parts: Message['parts']
  }>()
  const [image, setImage] = useState<{
    scope: string
    messageId: string
    text: string
    parts: Message['parts']
  }>()
  const imageOn = conclusionImage.use()
  const presenting = useBroadcastModeEnabled()
  const canImage =
    imageOn &&
    !presenting &&
    visible &&
    !!teamId &&
    !tab.readOnly &&
    !tab.foreign &&
    !tab.unsaved &&
    !tab.archived &&
    !tab.slackThread &&
    canWriteClipboardItems()
  const identity = JSON.stringify([teamId, userId, tab.sessionId])
  const scope = accountScoped(identity)
  const source = picked && tab.messages.find(({ id }) => id === picked.quote.messageId)
  // A refreshed transcript can replace its objects without having changed the quote.
  const sameText = (parts: Message['parts']) =>
    JSON.stringify(parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])))
  const imageSource = image && tab.messages.find(({ id }) => id === image.messageId)
  const showImage =
    canImage &&
    !!image &&
    !!imageSource &&
    !accountLeft() &&
    image.scope === scope &&
    (imageSource.parts === image.parts || sameText(imageSource.parts) === sameText(image.parts))

  if (image && !showImage) setImage(undefined)
  const prepareImage = ({ messageId, text }: { messageId: string; text: string }) => {
    const message = tab.messages.find(({ id }) => id === messageId)

    if (canImage && message && !accountLeft() && !getBroadcastMode())
      setImage({ scope, messageId, text, parts: message.parts })
  }
  const unchanged =
    source &&
    picked &&
    (source.parts === picked.parts || sameText(source.parts) === sameText(picked.parts))
  const excerpt =
    visible && !tab.readOnly && !accountLeft() && picked?.scope === scope && unchanged
      ? picked?.quote
      : undefined

  if (picked && !excerpt) setPicked(undefined)
  const canAsk = useExcerptQuestionAvailable(visible && !tab.readOnly && !!teamId)
  const canStartProject = useCapability(teamId, 'projectFromSelection')
  const askAbout = (quote: QuoteSelectionTarget) => {
    const selected = tab.messages.find(({ id }) => id === quote.messageId)

    if (selected && !accountLeft()) setPicked({ scope, quote, parts: selected.parts })
  }
  const closeExcerpt = () => {
    setPicked(undefined)
    root.current?.focus({ preventScroll: true })
  }
  const insert = (text: string) => {
    const editor = composer?.querySelector<HTMLDivElement>(
      'div[contenteditable="true"][role="textbox"]',
    )

    if (!editor || accountLeft() || accountScoped(identity) !== scope) return
    setPicked(undefined)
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
  const quotePopover = (
    onSelectProject?: (quote: QuoteSelectionTarget) => void,
    reviewing = false,
  ) => (
    <WikiQuotePopover
      teamId={tab.isBot || tab.unsaved || tab.archived || tab.slackThread ? undefined : teamId}
      sessionId={tab.sessionId}
      rootRef={root}
      active={visible && !tab.readOnly && !excerpt && !showImage && !reviewing}
      onQuote={onQuote}
      onImage={canImage ? prepareImage : undefined}
      onAskExcerpt={canAsk && composer ? askAbout : undefined}
      onSelectProject={onSelectProject}
    />
  )
  const canCollect =
    canStartProject && visible && !tab.readOnly && tab.canStartSelectedProject && !accountLeft()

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
      {canCollect && teamId && userId ? (
        <SelectedProject
          key={scope}
          teamId={teamId}
          userId={userId}
          sessionId={tab.sessionId}
          messages={tab.messages}
          onReturn={() => root.current?.focus({ preventScroll: true })}
        >
          {quotePopover}
        </SelectedProject>
      ) : (
        quotePopover()
      )}
      {showImage && image && (
        <ConclusionImageDialog
          text={image.text}
          stillAllowed={() =>
            !getBroadcastMode() &&
            !accountLeft() &&
            accountScoped(identity) === image.scope &&
            conclusionImage.read()
          }
          onClose={() => setImage(undefined)}
        />
      )}
      {excerpt && visible && canAsk && teamId && composer && (
        <ExcerptQuestion
          teamId={teamId}
          sessionId={tab.sessionId}
          title={((tab.isBot || tab.berga) && tab.title) || t('Agent')}
          excerpt={excerpt}
          onClose={closeExcerpt}
          onInsert={insert}
        />
      )}
    </QuoteJumpContext.Provider>
  )
}
