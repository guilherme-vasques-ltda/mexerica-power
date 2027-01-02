import { MailCheck, ShieldAlert } from 'lucide-react'
import { useId, useState } from 'react'

import { chatTime } from '../../components/sidebar/chat-preview'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { useClockPresentation } from '../clock-format/preference'

import { HELD_REPLY_MAX, HELD_TEXT_MAX } from './contract'
import { useHeldDecision } from './useHeldMessages'

import type { HeldMessage } from './contract'

const QUOTE =
  'max-h-60 overflow-y-auto whitespace-pre-wrap break-words border-s-2 border-line-control ps-2.5 text-[12.5px] text-secondary'

/**
 * A message an automation received and the Bot has not seen, because part of it reads like a
 * planted order. The person runs it as it is, edited or with a reply, or marks it as read.
 * One marked as read stays in the chat's history as a single line.
 */
export function HeldMessageCard({
  teamId,
  message,
  onOpen,
}: {
  teamId: string
  message: HeldMessage
  /** Opens the conversation it was sent to; absent when it is the one on screen. */
  onOpen?: () => void
}) {
  useClockPresentation()
  const decide = useHeldDecision(teamId, message.id)
  const [writing, setWriting] = useState<'edit' | 'reply'>()
  // Cancelling gives the focus back to the button that opened the field.
  const [left, setLeft] = useState<'edit' | 'reply'>()
  const { automation, excerpt, text, heldAt } = message
  const full = (
    <details className="mt-1.5 text-[12px] text-tertiary">
      <summary className="w-fit cursor-pointer rounded hover:text-main focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-line-focus">
        {t('Show full message')}
      </summary>
      <p dir="auto" className={`mt-1.5 ${QUOTE}`}>
        {text}
      </p>
    </details>
  )
  const time = (
    <time dateTime={heldAt} className="shrink-0 text-tertiary">
      {chatTime(heldAt)}
    </time>
  )

  if (message.state === 'read')
    return (
      <div className="px-3 py-1 text-[12px] text-secondary">
        <div className="flex items-start gap-2">
          <MailCheck aria-hidden className="mt-0.5 size-3.5 shrink-0 text-tertiary" />
          <span className="min-w-0 flex-1 break-words">
            {t('Message from {automation} marked as read. The Bot did not get it.', { automation })}
          </span>
          {time}
        </div>
        <div className="ps-[22px]">{full}</div>
      </div>
    )

  return (
    <article
      data-held-message={message.id}
      className="rounded-lg border border-line-control bg-surface-muted px-3 py-2.5 text-[12.5px]"
    >
      <div className="flex items-start gap-2">
        <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-status-attention" />
        <h3 className="min-w-0 flex-1 break-words font-medium text-main">
          {t('Message held: {automation}', { automation })}
        </h3>
        {time}
      </div>
      <div className="mt-1 ps-6">
        <p className="text-secondary">
          {t('It may hide an order meant to trick the Bot. The Bot has not seen it.')}
        </p>
        {writing ? (
          <HeldMessageEditor
            key={writing}
            kind={writing}
            initial={writing === 'edit' ? text : ''}
            busy={decide.isPending}
            onCancel={() => {
              setLeft(writing)
              setWriting(undefined)
            }}
            onSend={(value) => decide.mutate({ action: writing, text: value })}
          />
        ) : (
          <>
            <blockquote dir="auto" aria-label={t('Suspicious part')} className={`mt-2 ${QUOTE}`}>
              {excerpt}
            </blockquote>
            {full}
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <Button
                size="xs"
                variant="secondary"
                disabled={decide.isPending}
                onClick={() => decide.mutate({ action: 'run' })}
              >
                {t('Run anyway')}
              </Button>
              <Button
                size="xs"
                variant="secondary"
                disabled={decide.isPending}
                onClick={() => decide.mutate({ action: 'read' })}
              >
                {t('Mark as read')}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                disabled={decide.isPending}
                autoFocus={left === 'edit'}
                onClick={() => setWriting('edit')}
              >
                {t('Edit')}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                disabled={decide.isPending}
                autoFocus={left === 'reply'}
                onClick={() => setWriting('reply')}
              >
                {t('Reply')}
              </Button>
              {onOpen && (
                <Button size="xs" variant="ghost" onClick={onOpen}>
                  {t('Go to conversation')}
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </article>
  )
}

function HeldMessageEditor({
  kind,
  initial,
  busy,
  onCancel,
  onSend,
}: {
  kind: 'edit' | 'reply'
  initial: string
  busy: boolean
  onCancel: () => void
  onSend: (text: string) => void
}) {
  const [value, setValue] = useState(initial)
  const hintId = useId()

  return (
    <form
      className="mt-2 flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        onSend(value)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        event.stopPropagation()
        onCancel()
      }}
    >
      <textarea
        autoFocus
        aria-label={kind === 'edit' ? t('Edit the message') : t('Your reply')}
        aria-describedby={hintId}
        rows={kind === 'edit' ? 6 : 3}
        maxLength={kind === 'edit' ? HELD_TEXT_MAX : HELD_REPLY_MAX}
        value={value}
        disabled={busy}
        onChange={(event) => setValue(event.target.value)}
        className={`${fieldClass} block resize-y py-2`}
      />
      <p id={hintId} className="text-[12px] text-tertiary">
        {kind === 'edit'
          ? t('The Bot gets the message as you leave it here.')
          : t('The Bot gets the message together with your reply.')}
      </p>
      <div className="flex gap-1.5">
        <Button size="xs" variant="primary" type="submit" disabled={busy || !value.trim()}>
          {kind === 'edit' ? t('Run edited') : t('Reply and run')}
        </Button>
        <Button size="xs" variant="ghost" type="button" disabled={busy} onClick={onCancel}>
          {t('Cancel')}
        </Button>
      </div>
    </form>
  )
}
