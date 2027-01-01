import clsx from 'clsx'
import { ChevronDown } from 'lucide-react'
import { useId } from 'react'

import { QuestionMarker } from '../../components/agent/panel/QuestionMarker'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { ReactNode } from 'react'

/**
 * One question of a form. In a stepped one its heading is a button that opens it, and closed it
 * says its answer; what it holds stays mounted, so typed words and a recording are not lost.
 */
export function QuestionSection({
  number,
  question,
  answered,
  titled,
  note,
  steps,
  children,
}: {
  number: number
  question: string
  answered: boolean
  /** The card asks several, so each says which it is. */
  titled: boolean
  note?: string
  /** None for a form that shows every question. */
  steps?: { open: boolean; summary: string; onOpen: (open: boolean) => void }
  children: ReactNode
}) {
  const panel = useId()
  const open = !steps || steps.open
  const heading = (
    <>
      <QuestionMarker number={number} answered={answered} />
      <span className="min-w-0 flex-1 text-[15px] font-semibold leading-5 text-main">
        {question}
      </span>
      {note && <span className="shrink-0 text-[13px] leading-5 text-tertiary">{note}</span>}
    </>
  )

  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      {titled && !steps && (
        <legend className="mb-2 flex w-full items-start gap-2.5">{heading}</legend>
      )}
      {steps && (
        <legend className={clsx('w-full', open && 'mb-2')}>
          <Button
            variant="ghost"
            size="sm"
            data-step-header=""
            aria-expanded={open}
            aria-controls={panel}
            onClick={() => steps.onOpen(!open)}
            // A key held since the last answer must not close the question it opened.
            onKeyDown={(event) => event.repeat && event.preventDefault()}
            className="-mx-1.5 h-auto w-[calc(100%+0.75rem)] items-start justify-start gap-2.5 whitespace-normal rounded-lg px-1.5 py-1 text-start font-normal enabled:active:scale-100"
          >
            {heading}
            {!open && (
              <span
                dir="auto"
                className="max-w-[45%] shrink-0 truncate text-[13px] leading-5 text-secondary"
              >
                {steps.summary || t('To answer')}
              </span>
            )}
            <ChevronDown
              aria-hidden
              className={clsx('mt-0.5 size-4 shrink-0 text-tertiary', open && 'rotate-180')}
            />
          </Button>
        </legend>
      )}
      <div
        id={panel}
        hidden={!open}
        onFocus={() => steps?.onOpen(true)}
        onClickCapture={() => steps?.onOpen(true)}
        className={clsx('flex-col gap-2', open && 'flex', steps && 't-step-in')}
      >
        {children}
      </div>
    </fieldset>
  )
}
