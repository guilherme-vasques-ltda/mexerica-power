// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useLayoutEffect, useRef, useState } from 'react'

import { isConversationUnavailable, isSessionRejected } from '../../api/errors'
import { accountLeft, accountScoped } from '../../app/accountStorage'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'

import type { ExcerptAnswer } from '../../../shared/mexerica/chat-summary'
import type { QuoteSelectionTarget } from '../chat-quote/contract'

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
  if (id) void window.api.mexericaCancelExcerpt(id).catch(() => {})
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
  const [answer, setAnswer] = useState<ExcerptAnswer>()
  const [pending, setPending] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const action = useRef<HTMLButtonElement>(null)
  const request = useRef<string | undefined>(undefined)
  const account = useRef(accountScoped(''))
  const stillHere = () => !accountLeft() && account.current === accountScoped('')

  useLayoutEffect(
    () => () => {
      cancel(request.current)
      request.current = undefined
    },
    [],
  )
  useLayoutEffect(() => {
    if (document.activeElement === document.body) action.current?.focus({ preventScroll: true })
  }, [pending, answer])

  const ask = async () => {
    if (!stillHere() || request.current || !question.trim()) return
    const id = window.crypto.randomUUID()

    request.current = id
    setPending(true)
    setAnswer(undefined)
    try {
      const result = await window.api.mexericaAskExcerpt(id, {
        teamId,
        sessionId,
        messageId: excerpt.messageId,
        excerpt: excerpt.text,
        question,
        locale,
        ...(directBotId ? { directBotId } : {}),
      })

      if (request.current === id && stillHere()) setAnswer(result)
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
    <Modal open title={t('Ask about this excerpt')} onClose={onClose} closeOnBackdrop={false}>
      <form
        className="flex flex-col gap-3 p-4"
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
        <p className="text-xs text-secondary">
          {t('Only this excerpt and your question go to the AI. The answer may use your balance.')}
        </p>
        <label className="flex flex-col gap-1 text-sm text-main">
          {t('Your question')}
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
        <div role="status" className="text-sm text-secondary">
          {pending && t('Waiting for an answer…')}
          {answer?.text && (
            <p dir="auto" className="selectable whitespace-pre-wrap break-words text-main">
              {answer.text}
            </p>
          )}
        </div>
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
          ) : answer?.text ? (
            <Button
              key="insert"
              ref={action}
              type="button"
              onClick={() => stillHere() && onInsert(answer.text, answer.revision)}
            >
              {t('Add to draft')}
            </Button>
          ) : (
            <Button key="ask" ref={action} type="submit" disabled={!question.trim()}>
              {t('Ask')}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}
