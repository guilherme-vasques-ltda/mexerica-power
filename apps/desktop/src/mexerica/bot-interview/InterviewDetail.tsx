import { Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { AdjustCase } from './AdjustCase'
import { failureText } from './texts'

import type { BotInterviewActions } from './useBotInterview'
import type { Interview } from '../../../shared/mexerica/bot-interview'

function Passage({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <h4 className="text-[12.5px] font-medium text-secondary">{label}</h4>
      <p
        dir="auto"
        className="selectable mt-1 whitespace-pre-wrap break-words text-[13px] leading-5 text-main"
      >
        {text}
      </p>
    </div>
  )
}

function Outcome({ item }: { item: Interview }) {
  return (
    <div aria-live="polite" className="rounded-lg bg-surface-sunken p-3">
      {item.status === 'running' && (
        <p className="flex items-center gap-2 text-[13px] text-secondary">
          <Loader2 aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
          {t('The Bot is answering…')}
        </p>
      )}
      {item.status === 'failed' && (
        <p className="text-[13px] text-status-warning">{failureText(item.failure)}</p>
      )}
      {item.status === 'cancelled' && (
        <p className="text-[13px] text-secondary">{t('You stopped this case.')}</p>
      )}
      {item.answer !== undefined && <Passage label={t('Its answer')} text={item.answer} />}
    </div>
  )
}

/** One case: what was asked, what the Bot answered and the person's verdict. */
export function InterviewDetail({
  item,
  busy,
  started,
  note,
  onNote,
  actions,
  onRunAgain,
}: {
  item: Interview
  /** A case is running, so no other may start. */
  busy: boolean
  /** The person just started it here, so the keyboard goes on to its actions. */
  started: boolean
  /** What the person wrote to improve it; undefined while they wrote nothing. */
  note: string | undefined
  onNote: (note: string | undefined) => void
  actions: BotInterviewActions
  onRunAgain: (item: Interview) => void
}) {
  const [adjusting, setAdjusting] = useState(note !== undefined)
  const steps = useRef<HTMLDivElement>(null)
  const held = useRef(started)
  const { cancel, review, adjust } = actions
  const answered = item.status === 'answered'
  const judged = answered && item.current

  // The control in use goes away as the case moves on: the keyboard follows to the next step.
  useEffect(() => {
    if (held.current && document.activeElement === document.body)
      steps.current?.querySelector<HTMLElement>('button')?.focus()
  }, [item.status, judged, adjusting])

  return (
    <div className="space-y-4">
      <Passage label={t('What you ask')} text={item.prompt} />
      {item.watch && <Passage label={t('What to look for')} text={item.watch} />}
      <Outcome item={item} />
      {answered && !item.current && (
        <p className="text-[12.5px] text-status-warning">
          {t('The instructions changed after this answer. Test again to see how it answers now.')}
        </p>
      )}
      <div
        ref={steps}
        onFocus={() => {
          held.current = true
        }}
        onBlur={({ relatedTarget }) => {
          if (relatedTarget) held.current = false
        }}
      >
        {adjusting && answered ? (
          <AdjustCase
            item={item}
            note={note ?? item.note ?? ''}
            onNote={onNote}
            actions={actions}
            onRunAgain={onRunAgain}
            onBack={() => {
              adjust.reset()
              setAdjusting(false)
            }}
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            {item.status === 'running' && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={cancel.isPending}
                focusableWhenDisabled
                onClick={() => cancel.mutate(item.id)}
              >
                {t('Stop')}
              </Button>
            )}
            {judged && (
              <>
                <Button
                  type="button"
                  size="sm"
                  disabled={review.isPending || item.verdict === 'passed'}
                  focusableWhenDisabled
                  onClick={() => review.mutate({ id: item.id, verdict: 'passed' })}
                >
                  {t('Passed')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setAdjusting(true)}
                >
                  {t('Adjust and test again')}
                </Button>
              </>
            )}
            {item.status !== 'running' && !judged && (
              <Button
                type="button"
                size="sm"
                disabled={busy}
                focusableWhenDisabled
                onClick={() => onRunAgain(item)}
              >
                {t('Test again')}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
