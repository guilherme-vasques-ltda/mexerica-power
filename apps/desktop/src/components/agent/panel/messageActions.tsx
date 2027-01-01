// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import clsx from 'clsx'
import { Check, Copy, Pencil, ThumbsDown, ThumbsUp } from 'lucide-react'
import { useCallback, useContext, useEffect, useRef, useState } from 'react'

import { t } from '../../../i18n'
import { comboText, isMac } from '../../../lib/platform'
import { ReviewDraft } from '../../../mexerica/chat/ReviewDraft'
import { EngineFeature } from '../../../mexerica/engine/EngineFeature'
import { ACTIONS_ON_HOVER, BergaScreenContext } from '../../../mexerica/berga/screen/context'
import { MarkUnreadButton } from '../../../mexerica/mark-unread/MarkUnreadButton'
import { SaveDecision } from '../../../mexerica/project-memory/SaveDecision'
import { RewindButton } from '../../../mexerica/chat/rewind/RewindButton'
import { ReadAloudButton } from '../../../mexerica/voice/ReadAloudButton'
import { AddReactionButton } from '../../reactions/MessageReactions'
import { toast } from '../../ui/toast'

import { isCopyReplyKey } from './copyReplyKey'
import { ownsShortcut } from './modelSelectorParts'
import { formatMessageTimestamp } from './streamText'
import { useClockPresentation } from '../../../mexerica/clock-format/preference'

import type { Message, MessageRating } from './model'
import type { ReactionTarget } from '../../reactions/reactionStore'

export function CopyMessageButton({
  text,
  label,
  shortcut = false,
}: {
  text: string
  label: string
  /** The latest reply answers ⌥⌘C in the panel holding focus. */
  shortcut?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const idleTitle = shortcut
    ? t('Copy ({shortcut})', { shortcut: comboText('mod+alt+c') })
    : t('Copy')
  const handleCopy = useCallback(() => {
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 1200)
      })
      .catch(() => {
        toast.error(t('Could not copy message'), t('Clipboard was blocked.'))
      })
  }, [text])

  useEffect(() => {
    if (!shortcut) return
    const onKeyDown = (event: KeyboardEvent) => {
      const button = buttonRef.current

      if (event.defaultPrevented || !isCopyReplyKey(event, isMac)) return
      if (!button || !ownsShortcut(button, '[data-copy-latest]')) return
      event.preventDefault()
      handleCopy()
    }

    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [shortcut, handleCopy])

  return (
    <button
      ref={buttonRef}
      type="button"
      data-copy-latest={shortcut ? '' : undefined}
      onClick={handleCopy}
      className="flex h-7 w-7 items-center justify-center rounded-md text-tertiary transition-colors hover:bg-state-hover hover:text-main outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus"
      title={copied ? t('Copied') : idleTitle}
      aria-label={copied ? t('Copied') : label}
    >
      <span className="t-icon-swap" data-state={copied ? 'b' : 'a'}>
        <span className="t-icon" data-icon="a">
          <Copy className="h-3.5 w-3.5" strokeWidth={1.8} />
        </span>
        <span className="t-icon" data-icon="b">
          <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
        </span>
      </span>
    </button>
  )
}

export function EditMessageButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-7 w-7 items-center justify-center rounded-md text-tertiary transition-colors hover:bg-state-hover hover:text-main outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus"
      title={t('Edit and run in a new task')}
      aria-label={t('Edit and run in a new task')}
    >
      <Pencil className="h-3.5 w-3.5" strokeWidth={1.8} />
    </button>
  )
}

// Copy / thumbs / timestamp row under an assistant reply. Hidden until the
// turn is hovered, except on the conversation's latest reply where the
// buttons stay visible (the timestamp is still hover-only there).
export function AssistantMessageActions({
  decision,
  text,
  createdAt,
  feedback,
  alwaysVisible,
  onSelectRating,
  reactTo,
}: {
  text: string
  decision?: { teamId: string; sessionId: string; messageId: string }
  /** Where the viewer reacts: a reaction is shown to all, the rating to no one. */
  reactTo?: { target: ReactionTarget; message: Pick<Message, 'id' | 'reactions'> }
  createdAt?: number
  feedback?: MessageRating
  alwaysVisible: boolean
  onSelectRating?: (rating: MessageRating | null) => void
}) {
  useClockPresentation()
  const newScreen = useContext(BergaScreenContext)
  const ratingButton = (rating: MessageRating) => {
    const selected = feedback === rating
    const Icon = rating === 'up' ? ThumbsUp : ThumbsDown

    return (
      <button
        type="button"
        onClick={() => onSelectRating?.(selected ? null : rating)}
        className={clsx(
          'flex h-7 w-7 items-center justify-center rounded-md transition-colors outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-line-focus',
          selected
            ? 'bg-state-selected text-main'
            : 'text-tertiary hover:bg-state-hover hover:text-main',
        )}
        title={rating === 'up' ? t('Good response') : t('Bad response')}
        aria-label={rating === 'up' ? t('Good response') : t('Bad response')}
        aria-pressed={selected}
      >
        <Icon className="h-3.5 w-3.5" strokeWidth={1.8} fill={selected ? 'currentColor' : 'none'} />
      </button>
    )
  }

  return (
    <div
      data-quote-ignore=""
      className={clsx(
        'flex items-center gap-0.5 pt-0.5 transition-opacity',
        newScreen
          ? ACTIONS_ON_HOVER
          : !alwaysVisible &&
              'opacity-0 group-hover/message:opacity-100 group-focus-within/message:opacity-100',
      )}
    >
      <CopyMessageButton text={text} label={t('Copy response')} shortcut={alwaysVisible} />
      <ReadAloudButton text={text} bot={decision} />
      {decision && (
        <EngineFeature>
          <ReviewDraft key={`${decision.messageId}-review`} {...decision} text={text} />
        </EngineFeature>
      )}
      {decision && <SaveDecision key={decision.messageId} {...decision} text={text} />}
      {decision && !alwaysVisible && <RewindButton messageId={decision.messageId} />}
      {decision && (
        <MarkUnreadButton sessionId={decision.sessionId} messageId={decision.messageId} />
      )}
      {onSelectRating && ratingButton('up')}
      {onSelectRating && ratingButton('down')}
      {reactTo && (
        <AddReactionButton
          target={reactTo.target}
          message={reactTo.message}
          className="h-7 w-7 rounded-md"
        />
      )}
      {typeof createdAt === 'number' && (
        <span
          className={clsx(
            'pl-1.5 text-[11px] text-tertiary tabular-nums',
            alwaysVisible &&
              'opacity-0 group-hover/message:opacity-100 group-focus-within/message:opacity-100 transition-opacity',
            newScreen && '[@media(hover:none)]:opacity-100',
          )}
        >
          {formatMessageTimestamp(createdAt)}
        </span>
      )}
    </div>
  )
}
