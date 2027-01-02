import { useEffect, useState } from 'react'
import { Button } from '../../../components/ui/button.tsx'
import { t } from '../../../i18n/index.ts'
import { CORNER_SEND_SETTLE_MS } from '../../../../shared/mexerica/skyberga-corner.ts'
import type { CornerBrowserState } from '../../../../shared/mexerica/skyberga-corner.ts'

type Question = Extract<CornerBrowserState, { mode: 'asking' }>['question']

export function SendQuestion({
  question,
  answer,
  focusWarning,
}: {
  question: Question
  answer: (yes: boolean) => void
  focusWarning?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const [settled, setSettled] = useState(false)
  const send = question.send

  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), CORNER_SEND_SETTLE_MS)

    return () => clearTimeout(timer)
  }, [])

  if (!send) return null
  const units = Array.from(new Intl.Segmenter().segment(send.message))
  const clipped = units.length > 160 && !expanded
  const message = clipped ? `${send.message.slice(0, units[160]?.index)}…` : send.message

  return (
    <section
      aria-label={question.title}
      className="border-t border-line-control px-3 py-2 text-[13px]"
      onKeyDownCapture={(event) => {
        if (event.key === 'Enter') event.preventDefault()
      }}
    >
      <strong>{question.title}</strong>
      <dl className="mt-1 space-y-1 text-secondary">
        <div className="flex items-baseline gap-2">
          <dt className="shrink-0">{t('Site')}</dt>
          <dd className="min-w-0 break-all">
            <bdi dir="ltr">{send.site}</bdi>
          </dd>
        </div>
        <div className="flex items-baseline gap-2">
          <dt className="shrink-0">{t('To')}</dt>
          <dd
            className="max-h-24 min-w-0 overflow-y-auto whitespace-pre-wrap break-words"
            tabIndex={0}
          >
            <bdi>{send.to}</bdi>
          </dd>
        </div>
      </dl>
      <p
        dir="auto"
        className="mt-2 max-h-28 overflow-y-auto whitespace-pre-wrap break-words"
        tabIndex={0}
      >
        {message}
      </p>
      {clipped && (
        <Button variant="ghost" size="xs" onClick={() => setExpanded(true)}>
          {t('View all ({count} more characters)', { count: units.length - 160 })}
        </Button>
      )}
      <p className="mt-1 text-xs text-secondary">{question.timeout}</p>
      {focusWarning && (
        <p role="status" className="mt-1 text-xs text-secondary">
          {t('Bring Mexerica to the front and try again')}
        </p>
      )}
      <div className="mt-2 flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={() => answer(false)}>
          {t("Don't send|support report")}
        </Button>
        <Button
          size="sm"
          disabled={clipped || !settled}
          onClick={(event) => {
            event.currentTarget.blur()
            answer(true)
          }}
        >
          {t('Send message')}
        </Button>
      </div>
    </section>
  )
}
