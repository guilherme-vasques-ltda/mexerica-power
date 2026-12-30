// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'

import { isConversationUnavailable, isSessionRejected } from '../../api/errors'
import { accountLeft, accountScoped } from '../../app/accountStorage'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'

import type { ExcerptAnswer } from '../../../shared/mexerica/chat-summary'
import type { QuoteSelectionTarget } from '../chat-quote/contract'

type AnsweredQuestion = ExcerptAnswer & { question: string }

type Props = {
  teamId: string
  sessionId: string
  directBotId?: string
  title: string
  excerpt: QuoteSelectionTarget
  onClose: () => void
  onInsert: (text: string, revision?: number) => void
}

function cancel(id?: string) {
  if (id) void window.api.mexericaCancelExcerpt(id).catch(() => undefined)
}

/** Mounted only for the selected excerpt in the visible conversation. */
export function ExcerptQuestion({
  teamId,
  sessionId,
  directBotId,
  title,
  excerpt,
  onClose,
  onInsert,
}: Props) {
  const [question, setQuestion] = useState('')
  const [latest, setLatest] = useState<AnsweredQuestion | null>(null)
  const [pending, setPending] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const card = useRef<HTMLElement>(null)
  const heading = useId()
  const panel = useId()
  const field = useRef<HTMLTextAreaElement>(null)
  const action = useRef<HTMLButtonElement>(null)
  const request = useRef<string | undefined>(undefined)
  const resultArea = useRef<HTMLDivElement>(null)
  const account = useRef(accountScoped(''))
  const stillHere = () => !accountLeft() && account.current === accountScoped('')
  const previous =
    directBotId === undefined && latest?.revision !== undefined
      ? { revision: latest.revision, question: latest.question, answer: latest.text }
      : undefined
  const canAsk = !latest || previous !== undefined

  useLayoutEffect(
    () => () => {
      cancel(request.current)
      request.current = undefined
    },
    [],
  )
  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true })
  }, [])
  useLayoutEffect(() => {
    if (!collapsed && document.activeElement === document.body)
      action.current?.focus({ preventScroll: true })
  }, [pending, collapsed])
  useLayoutEffect(() => {
    if (
      latest &&
      !collapsed &&
      (document.activeElement === document.body || card.current?.contains(document.activeElement))
    )
      (field.current ?? resultArea.current)?.focus({ preventScroll: true })
  }, [latest, collapsed])

  const ask = async () => {
    const asked = question.trim()

    if (!stillHere() || collapsed || request.current || !asked || !canAsk) return
    const id = window.crypto.randomUUID()

    request.current = id
    setPending(true)
    try {
      const result = await window.api.mexericaAskExcerpt(id, {
        teamId,
        sessionId,
        messageId: excerpt.messageId,
        excerpt: excerpt.text,
        question: asked,
        locale,
        ...(directBotId ? { directBotId } : {}),
        ...(previous ? { previous } : {}),
      })

      if (request.current === id && stillHere()) {
        setLatest({ ...result, question: asked })
        setQuestion('')
      }
    } catch (error) {
      if (request.current === id && stillHere()) {
        if (directBotId && (isConversationUnavailable(error) || isSessionRejected(error))) onClose()
        toast.apiError(t('Could not ask for an explanation'), error, {
          fallback: t('Check your connection and try again.'),
        })
      }
    } finally {
      if (request.current === id) {
        request.current = undefined
        setPending(false)
      }
    }
  }

  return (
    <aside
      ref={card}
      aria-labelledby={heading}
      data-quote-ignore=""
      className="sticky bottom-3 z-10 mx-4 my-3 flex max-h-[min(52vh,calc(100%_-_1.5rem))] max-w-[34rem] flex-col overflow-hidden rounded-[14px] border border-line-control bg-surface-raised shadow-[var(--surface-shadow)] sm:mx-auto"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }}
    >
      <div className="flex shrink-0 items-center gap-1 px-3 py-2">
        <h2 id={heading} className="min-w-0 flex-1 text-sm font-semibold text-main">
          {t('Ask about this excerpt')}
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-label={collapsed ? t('Reopen') : t('Collapse')}
          aria-expanded={!collapsed}
          aria-controls={panel}
          onClick={() => setCollapsed((wasCollapsed) => !wasCollapsed)}
        >
          {collapsed ? (
            <ChevronUp aria-hidden className="size-4" />
          ) : (
            <ChevronDown aria-hidden className="size-4" />
          )}
        </Button>
        <Button type="button" variant="ghost" size="xs" aria-label={t('Close')} onClick={onClose}>
          <X aria-hidden className="size-4" />
        </Button>
      </div>
      <form
        id={panel}
        hidden={collapsed}
        className={collapsed ? 'hidden' : 'flex min-h-0 flex-col gap-3 overflow-auto p-4'}
        onSubmit={(event) => {
          event.preventDefault()
          void ask()
        }}
      >
        <p className="text-sm text-main" dir="auto">
          {title}
        </p>
        <blockquote
          dir="auto"
          className="selectable max-h-32 overflow-auto border-s-2 border-line-brand bg-surface-sunken px-3 py-2 text-sm text-secondary whitespace-pre-wrap break-words"
        >
          {excerpt.text}
        </blockquote>
        <div
          ref={resultArea}
          tabIndex={-1}
          role="status"
          className="text-sm text-secondary empty:hidden"
        >
          {latest &&
            (directBotId ? (
              <p dir="auto" className="selectable whitespace-pre-wrap break-words text-main">
                {latest.text}
              </p>
            ) : (
              <QuestionAnswer turn={latest} />
            ))}
          {pending && <p className="mt-2">{t('Waiting for an answer…')}</p>}
        </div>
        {canAsk && (
          <>
            <p className="text-xs text-secondary">
              {latest
                ? t(
                    'The AI receives this excerpt, the last question and answer, and your new question. Each question may use your balance.',
                  )
                : t(
                    'Only this excerpt and your question go to the AI. The answer may use your balance.',
                  )}
            </p>
            <label className="flex flex-col gap-1 text-sm text-main">
              {latest ? t('Follow-up question') : t('Your question')}
              <textarea
                ref={field}
                dir="auto"
                value={question}
                maxLength={600}
                rows={3}
                readOnly={pending}
                onChange={(event) => setQuestion(event.target.value)}
                className="min-w-0 resize-y rounded-lg border border-line-control bg-surface-sunken p-2 focus-visible:ring-1 focus-visible:ring-line-focus"
              />
            </label>
          </>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {pending ? (
            <Button
              key="cancel"
              ref={action}
              type="button"
              variant="secondary"
              onClick={() => {
                cancel(request.current)
                request.current = undefined
                setPending(false)
                field.current?.focus({ preventScroll: true })
              }}
            >
              {t('Cancel')}
            </Button>
          ) : (
            <>
              {latest && (
                <Button
                  key="insert"
                  ref={canAsk ? undefined : action}
                  type="button"
                  variant={canAsk && question.trim() ? 'secondary' : 'primary'}
                  onClick={() => stillHere() && onInsert(latest.text, latest.revision)}
                >
                  {t('Add to draft')}
                </Button>
              )}
              {canAsk && (
                <Button key="ask" ref={action} type="submit" disabled={!question.trim()}>
                  {t('Ask')}
                </Button>
              )}
            </>
          )}
        </div>
      </form>
    </aside>
  )
}

function QuestionAnswer({ turn }: { turn: AnsweredQuestion }) {
  return (
    <dl className="selectable flex flex-col gap-1 whitespace-pre-wrap break-words">
      <dt className="font-medium">{t('Your question')}</dt>
      <dd dir="auto" className="text-main">
        {turn.question}
      </dd>
      <dt className="font-medium">{t('Response')}</dt>
      <dd dir="auto" className="text-main">
        {turn.text}
      </dd>
    </dl>
  )
}
