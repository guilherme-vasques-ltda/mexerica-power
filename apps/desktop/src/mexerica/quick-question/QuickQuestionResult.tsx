import { Copy } from 'lucide-react'
import { useId, useRef } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'

import { AnswerText } from './AnswerText'
import { excerptFromSelection } from './carry.ts'
import { SourceList } from './SourceList'

import type { QuickQuestionState } from './store.ts'
import type { QuickQuestionAnswer } from '../../../shared/mexerica/quick-question.ts'

async function copy({ text, sources }: QuickQuestionAnswer) {
  const listed = sources.map(({ id, title, url }) => `[${String(id)}] ${title} ${url}`)

  try {
    await navigator.clipboard.writeText([text, listed.join('\n')].filter(Boolean).join('\n\n'))
    toast.success(t('Copied'))
  } catch (error) {
    toast.apiError(t('Could not copy'), error, { fallback: t('Clipboard was blocked.') })
  }
}

/** The last question and its answer, and the one on the way. */
export function QuickQuestionResult({
  turn,
  pending,
  onFurther,
}: Pick<QuickQuestionState, 'turn' | 'pending'> & {
  onFurther?: (excerpt: string) => void
}) {
  const listId = useId()
  const answerRef = useRef<HTMLDivElement>(null)
  const picked = useRef('')

  return (
    <div role="status" className="flex flex-col gap-3 empty:hidden">
      {turn && (
        <section className="selectable flex flex-col gap-2 break-words">
          <p dir="auto" className="whitespace-pre-wrap font-medium text-main">
            {turn.question}
          </p>
          <div ref={answerRef}>
            <AnswerText answer={turn.answer} listId={listId} />
          </div>
          {turn.answer.research === 'off' && (
            <p className="text-xs text-secondary">{t('Answered without searching the web.')}</p>
          )}
          {turn.answer.research === 'partial' && (
            <p className="text-xs text-secondary">{t('Some pages could not be read.')}</p>
          )}
          {turn.answer.research !== 'off' && turn.answer.sources.length === 0 && (
            <p className="text-xs text-secondary">{t('The search found no pages.')}</p>
          )}
          <SourceList answer={turn.answer} listId={listId} />
          <div className="flex flex-wrap items-center gap-2">
            <IconButton
              type="button"
              size="sm"
              label={t('Copy answer')}
              icon={<Copy aria-hidden />}
              onClick={() => void copy(turn.answer)}
            />
            {onFurther && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-take-further
                onMouseDown={(event) => {
                  event.preventDefault()
                  picked.current = excerptFromSelection(answerRef.current, turn.answer.text)
                }}
                onClick={() =>
                  onFurther(
                    picked.current || excerptFromSelection(answerRef.current, turn.answer.text),
                  )
                }
              >
                {t('Take it further')}
              </Button>
            )}
          </div>
        </section>
      )}
      {pending && (
        <section className="flex flex-col gap-1">
          <p dir="auto" className="whitespace-pre-wrap break-words font-medium text-main">
            {pending.question}
          </p>
          <p className="text-secondary">
            {pending.search
              ? t('Searching the web and writing the answer…')
              : t('Waiting for an answer…')}
          </p>
        </section>
      )}
    </div>
  )
}
