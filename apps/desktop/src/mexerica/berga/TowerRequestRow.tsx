import clsx from 'clsx'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'

import { anyStatusLabel, pauseLabel, stepReason } from './labels'
import { StatusIcon } from './StatusIcon'
import { stepProgress } from './tower-model'

import type { BergaRequest } from './contract'

const rowClass = (selected: boolean) =>
  clsx(
    'group flex min-h-12 w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left text-[13.5px] outline-none transition-colors @[40rem]:px-4',
    'hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus',
    selected && 'bg-state-selected',
  )

export function TowerRequestRow({
  request,
  selected,
  botName,
  onSelect,
  onOpenSession,
}: {
  request: BergaRequest
  selected: boolean
  botName: (botId: string) => string | undefined
  onSelect: () => void
  onOpenSession: (sessionId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const { done, total } = stepProgress(request)
  const stepsId = `berga-request-steps-${request.id}`
  const pause = pauseLabel(request)

  return (
    <li className="border-b border-line-control/40 last:border-b-0">
      <div className="flex items-center">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={stepsId}
          aria-label={open ? t('Hide steps') : t('Show steps')}
          onClick={() => setOpen(!open)}
          className="ml-2 inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-tertiary outline-none hover:bg-state-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-line-focus"
        >
          {open ? (
            <ChevronDown aria-hidden className="size-3.5" />
          ) : (
            <ChevronRight aria-hidden className="size-3.5" />
          )}
        </button>
        <button
          type="button"
          data-tower-row=""
          aria-current={selected || undefined}
          onClick={onSelect}
          className={clsx(rowClass(selected), 'pl-1.5 @[40rem]:pl-2')}
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-surface-sunken/80">
            <StatusIcon status={request.status} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium text-primary">
              {request.title || t('Untitled')}
            </span>
            <span className="mt-0.5 block truncate text-[12px] text-secondary">
              {t('{done} of {total} steps', { done, total })}
            </span>
          </span>
          {pause && (
            <span className="shrink-0 rounded-md bg-surface-sunken px-2 py-0.5 text-[11.5px] font-medium text-secondary">
              {pause}
            </span>
          )}
          {(!pause || request.status === 'attention') && (
            <span className="hidden shrink-0 rounded-md bg-surface-sunken px-2 py-0.5 text-[11.5px] font-medium text-secondary @[40rem]:inline">
              {anyStatusLabel(request.status)}
            </span>
          )}
          <ChevronRight aria-hidden className="size-4 shrink-0 text-tertiary/70" />
        </button>
      </div>
      {open && (
        <ol
          id={stepsId}
          aria-label={t('Steps')}
          className="mb-2 ml-10 mr-3 border-l border-line-control/70 pl-3"
        >
          {request.steps.map((step, index) => {
            const { sessionId } = step

            return (
              <li
                key={`${String(index)}-${sessionId ?? step.title}`}
                className="flex min-h-8 items-center gap-2 py-1 text-[12.5px]"
              >
                <StatusIcon status={step.status} labelled />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-primary">{step.title || t('Untitled')}</span>
                  {stepReason(step) && (
                    <span className="block truncate text-[12px] text-secondary">
                      {stepReason(step)}
                    </span>
                  )}
                </span>
                <span className="shrink-0 truncate text-[12px] text-secondary">
                  {botName(step.botId) ?? ''}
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
