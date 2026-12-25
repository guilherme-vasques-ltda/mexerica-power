// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { CircleAlert, CircleCheck, CircleMinus, Eye, ListChecks } from 'lucide-react'

import { finalAction } from '../../../shared/mexerica/skyberga-result.ts'
import { QuietDetails } from '../outside-signals/QuietDetails'

import { sky } from './copy.ts'

import type { ResultLine, StepResult } from '../../../shared/mexerica/skyberga-result.ts'
import type { SkyKey } from './copy.ts'

const statusText = {
  finished: 'The reply was lost, so I checked the record without repeating anything.',
  running: 'Your original request is still running.',
  unknown: 'I couldn’t confirm what happened. I won’t repeat the steps.',
} satisfies Record<StepResult['status'], SkyKey>
const actionText = {
  open: 'App or website|stepResult',
  type: 'Typing|stepResult',
  click: 'Click|stepResult',
  key: 'Key press|stepResult',
  scroll: 'Scrolling|stepResult',
  send: 'Sending|stepResult',
  message: 'Message',
  note: 'Note',
  file: 'File',
  submit: 'Form submission|stepResult',
  delete: 'Permanent deletion|stepResult',
  save: 'Saving changes|stepResult',
} satisfies Record<ResultLine['action'], SkyKey>
const outcomeText = {
  changed: 'The screen changed|stepResult',
  saved: 'The app confirmed the save',
  sent: 'The chat marked the message as sent',
  uncertain: 'Not confirmed',
  skipped: 'Not done',
  cancelled: 'You cancelled',
  noNotice: 'Not done: notice unavailable',
} satisfies Record<ResultLine['outcome'], SkyKey>

function Mark({ outcome }: Pick<ResultLine, 'outcome'>) {
  if (outcome === 'saved' || outcome === 'sent')
    return <CircleCheck aria-hidden className="size-3.5 text-status-success" />
  if (outcome === 'uncertain' || outcome === 'noNotice')
    return <CircleAlert aria-hidden className="size-3.5 text-status-warning" />

  return outcome === 'changed' ? (
    <Eye aria-hidden className="size-3.5" />
  ) : (
    <CircleMinus aria-hidden className="size-3.5" />
  )
}

function Lines({ lines }: { lines: ResultLine[] }) {
  return lines.map(({ action, outcome }, index) => (
    <li key={index} className="flex items-start gap-1.5">
      <span className="mt-0.5 flex w-3.5 shrink-0 justify-center">
        <Mark outcome={outcome} />
      </span>
      <span>
        <span className="font-medium text-main">{sky(actionText[action])}</span>
        {' · '}
        {sky(outcomeText[outcome])}
      </span>
    </li>
  ))
}

const important = ({ action, outcome }: ResultLine) =>
  finalAction(action) || (outcome !== 'changed' && outcome !== 'skipped')

export function StepResultNotice({ result }: { result: StepResult }) {
  const main = result.lines.filter(important)
  const other = main.length ? result.lines.filter((line) => !important(line)) : []

  return (
    <div
      data-quote-ignore=""
      data-skyberga-result=""
      className="w-fit max-w-full rounded-lg border border-line-control bg-surface-muted px-3 py-2 text-[13px] leading-5 text-secondary [overflow-wrap:anywhere]"
    >
      <div role="status">
        <div className="flex items-start gap-1.5">
          {result.status === 'unknown' ? (
            <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-status-warning" />
          ) : (
            <ListChecks aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          )}
          <span>
            <bdi className="font-medium text-main">Skyberga</bdi> · {sky(statusText[result.status])}
          </span>
        </div>
        {result.lines.length > 0 && (
          <ol className="mt-2 space-y-1 border-t border-line-control pt-2">
            <Lines lines={main.length ? main : result.lines} />
          </ol>
        )}
      </div>
      {other.length > 0 && (
        <div className="mt-1">
          <QuietDetails label={sky('Other steps|stepResult')}>
            <ol className="mt-1 space-y-1">
              <Lines lines={other} />
            </ol>
          </QuietDetails>
        </div>
      )}
    </div>
  )
}
