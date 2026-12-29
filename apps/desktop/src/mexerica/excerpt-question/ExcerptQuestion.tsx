// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { locale, t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'

import type { QuoteSelectionTarget } from '../chat-quote/contract'

export function useExcerptQuestionAvailable(enabled: boolean) {
  const userId = useCurrentUser()?.id

  return (
    useQuery({
      queryKey: queryKeys.excerptQuestionAvailable(userId),
      queryFn: async () => (await window.api.mexericaExcerptQuestionAvailable?.()) ?? false,
      enabled: enabled && Boolean(userId),
      retry: false,
      staleTime: Infinity,
    }).data === true
  )
}

type Props = {
  teamId: string
  sessionId: string
  title: string
  excerpt: QuoteSelectionTarget
  onClose: () => void
  onInsert: (text: string) => void
}

function cancel(id?: string) {
  if (id) void window.api.mexericaCancelExcerpt(id).catch(() => {})
}

/** Mounted only for the selected excerpt in the visible conversation. */
export function ExcerptQuestion({ teamId, sessionId, title, excerpt, onClose, onInsert }: Props) {
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [pending, setPending] = useState(false)
  const request = useRef<string | undefined>(undefined)

  useEffect(
    () => () => {
      cancel(request.current)
      request.current = undefined
    },
    [],
  )

  const ask = async () => {
    if (request.current || !question.trim()) return
    const id = window.crypto.randomUUID()

    request.current = id
    setPending(true)
    setAnswer('')
    try {
      const result = await window.api.mexericaAskExcerpt(id, {
        teamId,
        sessionId,
        messageId: excerpt.messageId,
        excerpt: excerpt.text,
        question,
        locale,
      })

      if (request.current === id) setAnswer(result.text)
    } catch (error) {
      if (request.current === id)
        toast.apiError(t('Could not ask for an explanation'), error, {
          fallback: t('Check your connection and try again.'),
        })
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
          {answer && (
            <p dir="auto" className="selectable whitespace-pre-wrap break-words text-main">
              {answer}
            </p>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {pending ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                cancel(request.current)
                request.current = undefined
                setPending(false)
              }}
            >
              {t('Cancel')}
            </Button>
          ) : answer ? (
            <Button type="button" onClick={() => onInsert(answer)}>
              {t('Add to draft')}
            </Button>
          ) : (
            <Button type="submit" disabled={!question.trim()}>
              {t('Ask')}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}
