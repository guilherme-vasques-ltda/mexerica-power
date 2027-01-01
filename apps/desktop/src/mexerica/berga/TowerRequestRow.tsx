import clsx from 'clsx'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'

import { pauseLabel, requestRowLabel, stepLabel, stepReason, stepTone } from './labels'
import { requestActivity } from './request-activity'
import { StepWait } from './StepWait'
import { StatusIcon } from './StatusIcon'
import { requestDisplayStatus, stepProgress } from './tower-model'
import { rowClass } from './tower-row-class'

import type { BergaRequest } from './contract'

function Activity({ text }: { text: string }) {
  return (
    <span className="mt-0.5 block break-words text-[12px] tabular-nums text-secondary">{text}</span>
  )
}

function CompactRequestRow({
  request,
  selected,
  onSelect,
  activity,
}: {
  request: BergaRequest
  selected: boolean
  onSelect: () => void
  activity: string
}) {
  return (
    <li>
      <button
        type="button"
        data-tower-row=""
        aria-current={selected || undefined}
        onClick={onSelect}
        className={clsx(rowClass(selected), 'gap-2')}
      >
        <StatusIcon status={requestDisplayStatus(request)} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-primary">{request.title || t('Untitled')}</span>
          <span className="mt-0.5 block truncate text-[12px] text-secondary">
            {requestRowLabel(request)}
          </span>
          {activity && <Activity text={activity} />}
        </span>
      </button>
    </li>
  )
}

export function RequestRow({
  request,
  selected,
  botName,
  onSelect,
  onOpenSession,
  compact,
}: {
  request: BergaRequest
  selected: boolean
  botName: (botId: string) => string | undefined
  onSelect: () => void
  onOpenSession: (sessionId: string) => void
  compact: boolean
}) {
  const [open, setOpen] = useState(false)
  const { done, total } = stepProgress(request)
  const stepsId = `berga-request-steps-${request.id}`
  const display = requestDisplayStatus(request)
  const label = requestRowLabel(request)
  const activity = requestActivity(request)
  const expanded = open && !selected

  if (compact)
    return (
      <CompactRequestRow
        request={request}
        selected={selected}
        onSelect={onSelect}
        activity={activity}
      />
    )

  return (
    <li>
      <div className="flex items-center gap-1">
        {selected ? (
          <span aria-hidden className="size-7 shrink-0" />
        ) : (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={stepsId}
            aria-label={open ? t('Hide steps') : t('Show steps')}
            onClick={() => setOpen(!open)}
            className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-tertiary outline-none hover:bg-state-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-line-focus"
          >
            {open ? (
              <ChevronDown aria-hidden className="size-3.5" />
            ) : (
              <ChevronRight aria-hidden className="size-3.5" />
            )}
          </button>
        )}
        <button
          type="button"
          data-tower-row=""
          aria-current={selected || undefined}
          onClick={onSelect}
          className={rowClass(selected)}
        >
          <StatusIcon status={display} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-primary">{request.title || t('Untitled')}</span>
            {activity && <Activity text={activity} />}
          </span>
          {!selected && (
            <>
              {pauseLabel(request) && (
                <span className="shrink-0 rounded-md bg-surface-sunken px-1.5 py-0.5 text-[12px] font-medium text-secondary">
                  {pauseLabel(request)}
                </span>
              )}
              <span className="shrink-0 text-[12px] tabular-nums text-secondary">
                {t('{done} of {total} steps', { done, total })}
              </span>
              {(!pauseLabel(request) || display === 'attention') && (
                <span
                  className={clsx(
                    'hidden shrink-0 truncate text-right text-[12px] text-secondary @[40rem]:inline',
                    display === 'attention' ? 'max-w-48' : 'w-24',
                  )}
                >
                  {label}
                </span>
              )}
            </>
          )}
        </button>
      </div>
      {expanded && (
        <ol
          id={stepsId}
          aria-label={t('Steps')}
          className="ml-9 border-l border-line-control/70 pl-2"
        >
          {request.steps.map((step, index) => {
            const { sessionId } = step
            const bot = botName(step.botId)

            return (
              <li
                key={`${String(index)}-${step.sessionId ?? step.title}`}
                data-request-step={step.index}
                tabIndex={step.index === undefined ? undefined : -1}
                className="flex min-h-8 items-center gap-2 py-1 text-[12.5px]"
              >
                <StatusIcon
                  status={step.status}
                  outcome={step.outcome?.kind}
                  label={stepLabel(step)}
                  labelled
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-primary">{step.title || t('Untitled')}</span>
                  {!stepReason(step, bot) && <StepWait step={step} steps={request.steps} />}
                  {stepReason(step, bot) && (
                    <span className="block truncate text-[12px] text-secondary">
                      {stepReason(step, bot)}
                    </span>
                  )}
                </span>
                <span className="max-w-64 shrink-0 truncate text-right text-[12px]">
                  <span className={`font-medium ${stepTone(step)}`}>{stepLabel(step)}</span>
                  {bot && (
                    <span className="text-secondary"> · {t('Bot {name}', { name: bot })}</span>
                  )}
                </span>
                {sessionId && (
                  <button
                    type="button"
                    onClick={() => onOpenSession(sessionId)}
                    className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-[12px] font-medium text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-line-focus"
                  >
                    {t('Open')}
                  </button>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </li>
  )
}
