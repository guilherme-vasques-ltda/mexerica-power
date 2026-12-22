import { ChevronRight, CircleAlert } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'
import { approxUsd, usdText } from '../voice/cost'

import { shortTime } from './labels'
import { pullName } from './parse-until'
import { checkLabel } from './until-labels'

import type { BergaAttempt, BergaUntil } from './step-types'

function progress(until: BergaUntil): string {
  return [
    until.attempt > 0 &&
      t('Attempt {number} of {total}', { number: until.attempt, total: until.maxAttempts }),
    until.costUsd === undefined
      ? t('Up to {limit}', { limit: usdText(until.maxCostUsd) })
      : t('{cost} of {limit}', {
          cost: approxUsd(until.costUsd),
          limit: usdText(until.maxCostUsd),
        }),
    !until.end && until.deadlineAt && t('Until {time}', { time: shortTime(until.deadlineAt) }),
  ]
    .filter(Boolean)
    .join(' · ')
}

function Attempt({ attempt, number }: { attempt: BergaAttempt; number: number }) {
  const { check } = attempt

  return (
    <li>
      <p className="text-[12px] font-semibold text-secondary">
        {[
          t('Attempt {number}', { number }),
          shortTime(attempt.startedAt),
          attempt.costUsd !== undefined && approxUsd(attempt.costUsd),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {check && (
        <p className="mt-0.5 break-words text-[12.5px] text-primary">
          {checkLabel(check.state)}
          {check.failed.length > 0 && `: ${check.failed.join(', ')}`}
        </p>
      )}
      {attempt.summary && (
        <p className="mt-0.5 whitespace-pre-wrap break-words text-[12.5px] text-secondary">
          {attempt.summary}
        </p>
      )}
    </li>
  )
}

/** A repeating step's condition, limits and attempts; the reason it ended is the step's own. */
export function UntilDetails({ until }: { until: BergaUntil }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="mt-1 text-[12.5px] text-secondary">
      <p>
        {t('Repeats until the pull request checks pass')}
        {' · '}
        <a
          href={until.pullRequest}
          target="_blank"
          rel="noreferrer"
          className="rounded text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-line-focus"
        >
          {pullName(until.pullRequest)}
        </a>
      </p>
      <p className="mt-0.5 tabular-nums">{progress(until)}</p>
      {until.verifying && <p className="mt-0.5">{t('Reading the checks on GitHub')}</p>}
      {until.stopUnconfirmed && (
        <p className="mt-1 flex items-start gap-1.5 text-[12px]">
          <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-status-attention" />
          <span>{t('The stop was not confirmed. Open the conversation to check.')}</span>
        </p>
      )}
      {until.attempts.length > 0 && (
        <details className="mt-1" onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary className="inline-flex w-fit cursor-pointer list-none items-center gap-1 rounded text-[12px] font-medium text-secondary outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-line-focus [&::-webkit-details-marker]:hidden">
            <ChevronRight
              aria-hidden
              className={`size-3.5 shrink-0 transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
            />
            {t('View attempts')}
          </summary>
          <ol className="mt-1.5 mb-1 flex flex-col gap-2 pl-5">
            {until.attempts.map((attempt, index) => (
              <Attempt
                key={`${String(index)}-${attempt.startedAt}`}
                attempt={attempt}
                number={index + 1}
              />
            ))}
          </ol>
        </details>
      )}
    </div>
  )
}
